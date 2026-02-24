require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
const prisma = new PrismaClient();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// --- Wet Wipes Step Templates ---
const STEP_TEMPLATES = [
  'Verify WO + SKU on line',
  'Load nonwoven roll stock',
  'Load packaging film',
  'Prepare / verify solution batch',
  'Set machine speed + settings',
  'First article quality check',
  'Start production',
  'Mid-run quality check',
  'End-of-run cleanup + line clear',
];

// --- Audit Log Helper ---
async function logAudit(workOrderId, action, detail, performedBy) {
  try {
    await prisma.auditLog.create({
      data: { workOrderId, action, detail: detail || null, performedBy: performedBy || null },
    });
  } catch (err) {
    console.error('Audit log error:', err.message);
  }
}

// --- Auto-Complete Helper ---
async function checkAutoComplete(workOrderId) {
  const wo = await prisma.workOrder.findUnique({
    where: { id: workOrderId },
    include: { jobSteps: true },
  });
  if (!wo || wo.status !== 'Running') return false;

  const allStepsDone = wo.jobSteps.every((s) => s.status === 'Complete');
  const targetMet = wo.producedQuantity >= wo.targetQuantity;

  if (allStepsDone && targetMet) {
    await prisma.workOrder.update({
      where: { id: workOrderId },
      data: { status: 'Completed', endTime: new Date().toISOString() },
    });
    await logAudit(workOrderId, 'AUTO_COMPLETE', `All steps done, produced ${wo.producedQuantity}/${wo.targetQuantity}`, null);
    return true;
  }
  return false;
}

// --- Health ---
app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

// --- Work Orders ---

// GET all work orders
app.get('/api/workorders', async (req, res) => {
  try {
    const workOrders = await prisma.workOrder.findMany({
      include: { jobSteps: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
    res.json(workOrders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET single work order
app.get('/api/workorders/:id', async (req, res) => {
  try {
    const wo = await prisma.workOrder.findUnique({
      where: { id: parseInt(req.params.id) },
      include: {
        jobSteps: { orderBy: { sequence: 'asc' } },
        downtimeEvents: { orderBy: { startTime: 'desc' } },
        scrapEvents: { orderBy: { createdAt: 'desc' } },
        auditLogs: { orderBy: { createdAt: 'desc' }, take: 50 },
      },
    });
    if (!wo) return res.status(404).json({ error: 'Work order not found' });
    res.json(wo);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST create work order (auto-generates job steps)
app.post('/api/workorders', async (req, res) => {
  try {
    const { woNumber, sku, skuDescription, line, targetQuantity } = req.body;

    if (!woNumber || !sku || !skuDescription || !line || !targetQuantity) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // New WOs go to end of list
    const maxSort = await prisma.workOrder.aggregate({ _max: { sortOrder: true } });
    const nextSort = (maxSort._max.sortOrder ?? -1) + 1;

    const wo = await prisma.workOrder.create({
      data: {
        woNumber,
        sku,
        skuDescription,
        line,
        targetQuantity: parseInt(targetQuantity),
        sortOrder: nextSort,
        jobSteps: {
          create: STEP_TEMPLATES.map((name, i) => ({
            sequence: i + 1,
            name,
          })),
        },
      },
      include: { jobSteps: true },
    });

    res.status(201).json(wo);
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'WO number already exists' });
    }
    res.status(500).json({ error: err.message });
  }
});

// PUT reorder work orders
app.put('/api/workorders/reorder', async (req, res) => {
  try {
    const { orderedIds, reason, movedWoId } = req.body;
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return res.status(400).json({ error: 'orderedIds array is required' });
    }

    await prisma.$transaction(
      orderedIds.map((id, index) =>
        prisma.workOrder.update({
          where: { id: parseInt(id) },
          data: { sortOrder: index },
        })
      )
    );

    if (movedWoId) {
      await logAudit(
        parseInt(movedWoId),
        'REORDER',
        reason ? `Reprioritized: ${reason}` : 'Reprioritized (no reason given)',
        null
      );
    }

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH update work order (status, quantities)
app.patch('/api/workorders/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const updates = {};
    const allowed = ['status', 'producedQuantity', 'startTime', 'endTime'];

    for (const field of allowed) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (updates.producedQuantity !== undefined) {
      updates.producedQuantity = parseInt(updates.producedQuantity);
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No valid fields to update' });
    }

    const wo = await prisma.workOrder.update({
      where: { id },
      data: updates,
      include: {
        jobSteps: { orderBy: { sequence: 'asc' } },
        downtimeEvents: true,
        scrapEvents: true,
      },
    });

    if (updates.status) {
      await logAudit(id, 'STATUS_CHANGE', `Status changed to ${updates.status}`, req.body.performedBy || null);
    }

    res.json(wo);
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ error: 'Work order not found' });
    }
    res.status(500).json({ error: err.message });
  }
});

// PATCH complete a job step
app.patch('/api/workorders/:id/steps/:stepId', async (req, res) => {
  try {
    const workOrderId = parseInt(req.params.id);
    const stepId = parseInt(req.params.stepId);
    const { completedBy, notes } = req.body;

    if (!completedBy) {
      return res.status(400).json({ error: 'completedBy is required' });
    }

    // Verify step belongs to this work order
    const step = await prisma.jobStep.findFirst({
      where: { id: stepId, workOrderId },
    });

    if (!step) {
      return res.status(404).json({ error: 'Step not found for this work order' });
    }

    if (step.status === 'Complete') {
      return res.status(400).json({ error: 'Step is already complete' });
    }

    const updated = await prisma.jobStep.update({
      where: { id: stepId },
      data: {
        status: 'Complete',
        completedBy,
        completedTime: new Date().toISOString(),
        notes: notes || null,
      },
    });

    await logAudit(workOrderId, 'STEP_COMPLETE', `Step "${step.name}" completed`, completedBy);
    const autoCompleted = await checkAutoComplete(workOrderId);
    res.json({ ...updated, autoCompleted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Downtime ---

// POST start downtime for a work order
app.post('/api/workorders/:id/downtime', async (req, res) => {
  try {
    const workOrderId = parseInt(req.params.id);
    const { reason, createdBy } = req.body;

    if (!reason || !createdBy) {
      return res.status(400).json({ error: 'reason and createdBy are required' });
    }

    // Verify work order exists and is Running
    const wo = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
    if (!wo) return res.status(404).json({ error: 'Work order not found' });
    if (wo.status !== 'Running') {
      return res.status(400).json({ error: 'Can only start downtime on a Running work order' });
    }

    // Enforce: only one open downtime per WO at a time
    const openDowntime = await prisma.downtimeEvent.findFirst({
      where: { workOrderId, endTime: null },
    });
    if (openDowntime) {
      return res.status(409).json({ error: 'There is already an open downtime event for this work order' });
    }

    const event = await prisma.downtimeEvent.create({
      data: {
        workOrderId,
        reason,
        startTime: new Date().toISOString(),
        createdBy,
      },
    });

    await logAudit(workOrderId, 'DOWNTIME_START', `Reason: ${reason}`, createdBy);
    res.status(201).json(event);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH end a downtime event
app.patch('/api/downtime/:id/end', async (req, res) => {
  try {
    const id = parseInt(req.params.id);

    const event = await prisma.downtimeEvent.findUnique({ where: { id } });
    if (!event) return res.status(404).json({ error: 'Downtime event not found' });
    if (event.endTime) {
      return res.status(400).json({ error: 'Downtime event is already closed' });
    }

    const updated = await prisma.downtimeEvent.update({
      where: { id },
      data: { endTime: new Date().toISOString() },
    });

    await logAudit(event.workOrderId, 'DOWNTIME_END', `Reason: ${event.reason}`, event.createdBy);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Dashboard KPIs ---

app.get('/api/dashboard', async (req, res) => {
  try {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

    // Active WOs (Running or Paused)
    const activeCount = await prisma.workOrder.count({
      where: { status: { in: ['Running', 'Paused'] } },
    });

    // Completed today
    const completedToday = await prisma.workOrder.count({
      where: {
        status: 'Completed',
        endTime: { gte: todayStart },
      },
    });

    // WOs by status
    const allWOs = await prisma.workOrder.findMany({
      select: { status: true },
    });
    const wosByStatus = {};
    for (const wo of allWOs) {
      wosByStatus[wo.status] = (wosByStatus[wo.status] || 0) + 1;
    }

    // Total downtime today (minutes) — closed events that started today
    const todayDowntime = await prisma.downtimeEvent.findMany({
      where: {
        startTime: { gte: todayStart },
        endTime: { not: null },
      },
    });
    let downtimeMinutesToday = 0;
    for (const evt of todayDowntime) {
      const start = new Date(evt.startTime);
      const end = new Date(evt.endTime);
      downtimeMinutesToday += (end - start) / 60000;
    }
    // Include still-open downtime events that started today
    const openDowntimeToday = await prisma.downtimeEvent.findMany({
      where: {
        startTime: { gte: todayStart },
        endTime: null,
      },
    });
    for (const evt of openDowntimeToday) {
      const start = new Date(evt.startTime);
      downtimeMinutesToday += (now - start) / 60000;
    }
    downtimeMinutesToday = Math.round(downtimeMinutesToday);

    // Total scrap today
    const scrapToday = await prisma.scrapEvent.aggregate({
      where: { createdAt: { gte: todayStart } },
      _sum: { quantity: true },
    });

    // Last 10 events — gather recent activity from multiple tables
    const events = [];

    // Recent step completions
    const recentSteps = await prisma.jobStep.findMany({
      where: { status: 'Complete' },
      orderBy: { completedTime: 'desc' },
      take: 10,
      include: { workOrder: { select: { woNumber: true } } },
    });
    for (const s of recentSteps) {
      events.push({
        type: 'step_complete',
        time: s.completedTime,
        description: `Step "${s.name}" completed on ${s.workOrder.woNumber}`,
        by: s.completedBy,
      });
    }

    // Recent downtime starts
    const recentDowntimeStart = await prisma.downtimeEvent.findMany({
      orderBy: { startTime: 'desc' },
      take: 10,
      include: { workOrder: { select: { woNumber: true } } },
    });
    for (const d of recentDowntimeStart) {
      events.push({
        type: 'downtime_start',
        time: d.startTime,
        description: `Downtime started on ${d.workOrder.woNumber}: ${d.reason}`,
        by: d.createdBy,
      });
      if (d.endTime) {
        events.push({
          type: 'downtime_end',
          time: d.endTime,
          description: `Downtime ended on ${d.workOrder.woNumber}: ${d.reason}`,
          by: d.createdBy,
        });
      }
    }

    // Recent WO status changes (start/complete)
    const recentStarted = await prisma.workOrder.findMany({
      where: { startTime: { not: null } },
      orderBy: { startTime: 'desc' },
      take: 10,
      select: { woNumber: true, startTime: true, status: true },
    });
    for (const wo of recentStarted) {
      events.push({
        type: 'wo_start',
        time: wo.startTime,
        description: `Work Order ${wo.woNumber} started`,
      });
    }

    const recentCompleted = await prisma.workOrder.findMany({
      where: { status: 'Completed', endTime: { not: null } },
      orderBy: { endTime: 'desc' },
      take: 10,
      select: { woNumber: true, endTime: true },
    });
    for (const wo of recentCompleted) {
      events.push({
        type: 'wo_complete',
        time: wo.endTime,
        description: `Work Order ${wo.woNumber} completed`,
      });
    }

    // Sort all events by time desc, take top 10
    events.sort((a, b) => new Date(b.time) - new Date(a.time));
    const last10 = events.slice(0, 10);

    // --- OEE Calculation ---
    let oee = null;
    const oeeWOs = await prisma.workOrder.findMany({
      where: { status: { in: ['Running', 'Completed'] }, startTime: { not: null } },
      include: { downtimeEvents: true, scrapEvents: true },
    });

    if (oeeWOs.length > 0) {
      let totalElapsed = 0;
      let totalDowntime = 0;
      let totalProduced = 0;
      let totalTarget = 0;
      let totalScrapQty = 0;

      for (const w of oeeWOs) {
        const start = new Date(w.startTime);
        const end = w.endTime ? new Date(w.endTime) : now;
        const elapsed = (end - start) / 60000;
        totalElapsed += elapsed;

        for (const d of w.downtimeEvents) {
          const dStart = new Date(d.startTime);
          const dEnd = d.endTime ? new Date(d.endTime) : now;
          totalDowntime += (dEnd - dStart) / 60000;
        }

        totalProduced += w.producedQuantity;
        totalTarget += w.targetQuantity;
        for (const s of w.scrapEvents) {
          totalScrapQty += s.quantity;
        }
      }

      const availability = totalElapsed > 0 ? ((totalElapsed - totalDowntime) / totalElapsed) * 100 : 0;
      const performance = totalTarget > 0 ? (totalProduced / totalTarget) * 100 : 0;
      const quality = (totalProduced + totalScrapQty) > 0 ? (totalProduced / (totalProduced + totalScrapQty)) * 100 : 100;
      const overall = (availability / 100) * (performance / 100) * (quality / 100) * 100;

      oee = {
        availability: Math.round(availability * 10) / 10,
        performance: Math.round(performance * 10) / 10,
        quality: Math.round(quality * 10) / 10,
        overall: Math.round(overall * 10) / 10,
      };
    }

    res.json({
      activeCount,
      completedToday,
      downtimeMinutesToday,
      scrapToday: scrapToday._sum.quantity || 0,
      wosByStatus,
      recentEvents: last10,
      oee,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Scrap + Production Counts ---

// POST log a scrap event
app.post('/api/workorders/:id/scrap', async (req, res) => {
  try {
    const workOrderId = parseInt(req.params.id);
    const { quantity, reason, createdBy } = req.body;

    if (!quantity || !createdBy) {
      return res.status(400).json({ error: 'quantity and createdBy are required' });
    }

    const qty = parseInt(quantity);
    if (qty <= 0) {
      return res.status(400).json({ error: 'quantity must be greater than 0' });
    }

    const wo = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
    if (!wo) return res.status(404).json({ error: 'Work order not found' });
    if (wo.status !== 'Running') {
      return res.status(400).json({ error: 'Can only log scrap on a Running work order' });
    }

    const scrapEvent = await prisma.scrapEvent.create({
      data: {
        workOrderId,
        quantity: qty,
        reason: reason || null,
        createdBy,
      },
    });

    await logAudit(workOrderId, 'SCRAP', `${qty} units${reason ? ': ' + reason : ''}`, createdBy);
    res.status(201).json(scrapEvent);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH increment produced quantity
app.patch('/api/workorders/:id/produced', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { quantity } = req.body;

    if (!quantity) {
      return res.status(400).json({ error: 'quantity is required' });
    }

    const qty = parseInt(quantity);
    if (qty <= 0) {
      return res.status(400).json({ error: 'quantity must be greater than 0' });
    }

    const wo = await prisma.workOrder.findUnique({ where: { id } });
    if (!wo) return res.status(404).json({ error: 'Work order not found' });
    if (wo.status !== 'Running') {
      return res.status(400).json({ error: 'Can only update production on a Running work order' });
    }

    const updated = await prisma.workOrder.update({
      where: { id },
      data: { producedQuantity: wo.producedQuantity + qty },
      include: {
        jobSteps: { orderBy: { sequence: 'asc' } },
        downtimeEvents: { orderBy: { startTime: 'desc' } },
        scrapEvents: { orderBy: { createdAt: 'desc' } },
      },
    });

    const autoCompleted = await checkAutoComplete(id);
    res.json({ ...updated, autoCompleted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Shift Summary ---

app.get('/api/shift-summary', async (req, res) => {
  try {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

    // WOs active today: started today OR currently Running/Paused
    const workOrders = await prisma.workOrder.findMany({
      where: {
        OR: [
          { startTime: { gte: todayStart } },
          { status: { in: ['Running', 'Paused'] } },
        ],
      },
      include: {
        downtimeEvents: true,
        scrapEvents: true,
      },
    });

    if (workOrders.length === 0) {
      return res.json({
        woSummaries: [],
        templateSummary: 'No work orders were active during this shift.',
        aiSummary: null,
        aiError: null,
      });
    }

    // Build per-WO summaries
    const woSummaries = workOrders.map((wo) => {
      let downtimeMinutes = 0;
      const reasonCounts = {};
      for (const evt of wo.downtimeEvents) {
        const start = new Date(evt.startTime);
        const end = evt.endTime ? new Date(evt.endTime) : now;
        downtimeMinutes += (end - start) / 60000;
        reasonCounts[evt.reason] = (reasonCounts[evt.reason] || 0) + 1;
      }
      downtimeMinutes = Math.round(downtimeMinutes);

      const topReason = Object.entries(reasonCounts).sort((a, b) => b[1] - a[1])[0];

      const totalScrap = wo.scrapEvents.reduce((sum, e) => sum + e.quantity, 0);

      return {
        woNumber: wo.woNumber,
        sku: wo.skuDescription,
        line: wo.line,
        status: wo.status,
        produced: wo.producedQuantity,
        target: wo.targetQuantity,
        downtimeMinutes,
        topDowntimeReason: topReason ? topReason[0] : null,
        totalScrap,
      };
    });

    // Build template summary
    const lines = woSummaries.map((s) => {
      let text = `${s.line} ran ${s.woNumber} for ${s.sku}. Produced: ${s.produced}/${s.target}.`;
      if (s.downtimeMinutes > 0) {
        text += ` Downtime: ${s.downtimeMinutes} min`;
        if (s.topDowntimeReason) text += ` (mostly ${s.topDowntimeReason.toLowerCase()})`;
        text += '.';
      }
      if (s.totalScrap > 0) {
        text += ` Scrap: ${s.totalScrap} units.`;
      }
      return text;
    });
    const templateSummary = lines.join('\n');

    // AI summary (optional)
    let aiSummary = null;
    let aiError = null;

    if (req.query.ai === 'true') {
      const apiKey = process.env.ANTHROPIC_API_KEY;
      if (!apiKey) {
        aiError = 'ANTHROPIC_API_KEY is not configured. Set it in server/.env to enable AI summaries.';
      } else {
        try {
          const client = new Anthropic({ apiKey });
          const message = await client.messages.create({
            model: 'claude-sonnet-4-20250514',
            max_tokens: 512,
            messages: [
              {
                role: 'user',
                content: `You are a manufacturing shift supervisor assistant. Write a concise, professional shift summary narrative based on this data. Highlight any concerns (high downtime, low yield, scrap). Keep it to 1-2 short paragraphs.\n\nShift data:\n${JSON.stringify(woSummaries, null, 2)}`,
              },
            ],
          });
          aiSummary = message.content[0].text;
        } catch (err) {
          aiError = `AI summary failed: ${err.message}`;
        }
      }
    }

    res.json({ woSummaries, templateSummary, aiSummary, aiError });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
