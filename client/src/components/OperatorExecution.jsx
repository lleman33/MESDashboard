import { useState, useEffect, useCallback } from 'react'
import { useParams, useSearchParams, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import ConfirmDialog from './ConfirmDialog'

export default function OperatorExecution() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const operatorName = searchParams.get('operator') || ''

  const [wo, setWo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [actionLoading, setActionLoading] = useState(false)
  const [stepNotes, setStepNotes] = useState({})
  const [completingStep, setCompletingStep] = useState(null)
  const [downtimeReason, setDowntimeReason] = useState('Material Changeover')
  const [downtimeLoading, setDowntimeLoading] = useState(false)
  const [producedQty, setProducedQty] = useState(1)
  const [producedLoading, setProducedLoading] = useState(false)
  const [scrapQty, setScrapQty] = useState(1)
  const [scrapReason, setScrapReason] = useState('')
  const [scrapLoading, setScrapLoading] = useState(false)
  const [confirmAction, setConfirmAction] = useState(null)
  const [auditOpen, setAuditOpen] = useState(false)

  const fetchWO = useCallback(() => {
    fetch(`/api/workorders/${id}`)
      .then((res) => {
        if (!res.ok) throw new Error('Work order not found')
        return res.json()
      })
      .then((data) => {
        setWo(data)
        setLoading(false)
      })
      .catch((err) => {
        setError(err.message)
        setLoading(false)
      })
  }, [id])

  useEffect(() => {
    fetchWO()
  }, [fetchWO])

  const handleStatusAction = async (newStatus) => {
    setActionLoading(true)
    try {
      const body = { status: newStatus, performedBy: operatorName }
      if (newStatus === 'Running' && wo.status === 'Planned') {
        body.startTime = new Date().toISOString()
      }
      if (newStatus === 'Completed') {
        body.endTime = new Date().toISOString()
      }

      const res = await fetch(`/api/workorders/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || 'Failed to update status')
      }
      fetchWO()
      const messages = { Running: wo.status === 'Paused' ? 'Work order resumed' : 'Work order started', Paused: 'Work order paused', Completed: 'Work order completed' }
      toast.success(messages[newStatus] || 'Status updated')
    } catch (err) {
      setError(err.message)
    } finally {
      setActionLoading(false)
    }
  }

  const handleCompleteStep = async (stepId) => {
    setCompletingStep(stepId)
    try {
      const res = await fetch(`/api/workorders/${id}/steps/${stepId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          completedBy: operatorName,
          notes: stepNotes[stepId] || '',
        }),
      })
      const result = await res.json()
      if (!res.ok) {
        throw new Error(result.error || 'Failed to complete step')
      }
      setStepNotes((prev) => ({ ...prev, [stepId]: '' }))
      fetchWO()
      toast.success('Step completed')
      if (result.autoCompleted) {
        toast.success('Work order auto-completed!', { duration: 5000 })
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setCompletingStep(null)
    }
  }

  const DOWNTIME_REASONS = [
    'Material Changeover',
    'Jam',
    'QC Hold',
    'Maintenance',
    'Unknown',
  ]

  const openDowntime = wo?.downtimeEvents?.find((e) => !e.endTime) || null

  const handleStartDowntime = async () => {
    setDowntimeLoading(true)
    try {
      const res = await fetch(`/api/workorders/${id}/downtime`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: downtimeReason, createdBy: operatorName }),
      })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || 'Failed to start downtime')
      }
      fetchWO()
      toast.success('Downtime started')
    } catch (err) {
      setError(err.message)
    } finally {
      setDowntimeLoading(false)
    }
  }

  const handleEndDowntime = async (eventId) => {
    setDowntimeLoading(true)
    try {
      const res = await fetch(`/api/downtime/${eventId}/end`, {
        method: 'PATCH',
      })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || 'Failed to end downtime')
      }
      fetchWO()
      toast.success('Downtime ended')
    } catch (err) {
      setError(err.message)
    } finally {
      setDowntimeLoading(false)
    }
  }

  const formatDuration = (start, end) => {
    const ms = new Date(end) - new Date(start)
    const mins = Math.floor(ms / 60000)
    if (mins < 60) return `${mins} min`
    const hrs = Math.floor(mins / 60)
    const remMins = mins % 60
    return `${hrs}h ${remMins}m`
  }

  const totalDowntimeMinutes = () => {
    if (!wo?.downtimeEvents) return 0
    return wo.downtimeEvents.reduce((total, e) => {
      if (!e.endTime) return total
      return total + Math.floor((new Date(e.endTime) - new Date(e.startTime)) / 60000)
    }, 0)
  }

  const handleAddProduced = async () => {
    setProducedLoading(true)
    try {
      const res = await fetch(`/api/workorders/${id}/produced`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quantity: producedQty }),
      })
      const result = await res.json()
      if (!res.ok) {
        throw new Error(result.error || 'Failed to update produced quantity')
      }
      fetchWO()
      toast.success('Production recorded')
      if (result.autoCompleted) {
        toast.success('Work order auto-completed!', { duration: 5000 })
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setProducedLoading(false)
    }
  }

  const handleLogScrap = async () => {
    setScrapLoading(true)
    try {
      const res = await fetch(`/api/workorders/${id}/scrap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quantity: scrapQty,
          reason: scrapReason || null,
          createdBy: operatorName,
        }),
      })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || 'Failed to log scrap')
      }
      setScrapReason('')
      fetchWO()
      toast.success('Scrap logged')
    } catch (err) {
      setError(err.message)
    } finally {
      setScrapLoading(false)
    }
  }

  const totalScrap = () => {
    if (!wo?.scrapEvents) return 0
    return wo.scrapEvents.reduce((sum, e) => sum + e.quantity, 0)
  }

  const yieldPercent = () => {
    const produced = wo?.producedQuantity || 0
    const scrap = totalScrap()
    const total = produced + scrap
    if (total === 0) return null
    return Math.round((produced / total) * 100)
  }

  if (loading) return <p className="board-loading">Loading work order...</p>
  if (error && !wo) return <p className="board-error">{error}</p>
  if (!wo) return <p className="board-error">Work order not found</p>

  const completedSteps = wo.jobSteps.filter((s) => s.status === 'Complete').length
  const totalSteps = wo.jobSteps.length
  const progress = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0

  const renderActionButton = () => {
    if (wo.status === 'Planned') {
      return (
        <div className="action-group">
          <button
            className="btn btn-success"
            disabled={actionLoading}
            onClick={() => handleStatusAction('Running')}
          >
            {actionLoading ? 'Starting...' : 'Start Work Order'}
          </button>
          <button
            className="btn btn-danger"
            disabled={actionLoading}
            onClick={() => setConfirmAction({ type: 'cancel' })}
          >
            Cancel WO
          </button>
        </div>
      )
    }
    if (wo.status === 'Running') {
      return (
        <div className="action-group">
          <button
            className="btn btn-warning"
            disabled={actionLoading}
            onClick={() => handleStatusAction('Paused')}
          >
            {actionLoading ? 'Pausing...' : 'Pause'}
          </button>
          {completedSteps === totalSteps && (
            <button
              className="btn btn-success"
              disabled={actionLoading}
              onClick={() => setConfirmAction({ type: 'complete' })}
            >
              {actionLoading ? 'Completing...' : 'Complete Work Order'}
            </button>
          )}
          <button
            className="btn btn-danger"
            disabled={actionLoading}
            onClick={() => setConfirmAction({ type: 'cancel' })}
          >
            Cancel WO
          </button>
        </div>
      )
    }
    if (wo.status === 'Paused') {
      return (
        <div className="action-group">
          <button
            className="btn btn-success"
            disabled={actionLoading}
            onClick={() => handleStatusAction('Running')}
          >
            {actionLoading ? 'Resuming...' : 'Resume'}
          </button>
          <button
            className="btn btn-danger"
            disabled={actionLoading}
            onClick={() => setConfirmAction({ type: 'cancel' })}
          >
            Cancel WO
          </button>
        </div>
      )
    }
    if (wo.status === 'Completed') {
      return <span className="status-badge status-completed">Completed</span>
    }
    if (wo.status === 'Cancelled') {
      return <span className="status-badge status-cancelled">Cancelled</span>
    }
    return null
  }

  return (
    <div className="operator-execution">
      <button className="btn btn-secondary back-btn" onClick={() => navigate(-1)}>
        &larr; Back
      </button>

      {error && <p className="board-error">{error}</p>}

      {/* WO Header */}
      <div className="wo-detail-header">
        <div className="wo-detail-info">
          <h2>{wo.woNumber}</h2>
          <div className="wo-detail-meta">
            <span><strong>SKU:</strong> {wo.sku} — {wo.skuDescription}</span>
            <span><strong>Line:</strong> {wo.line}</span>
            <span><strong>Operator:</strong> {operatorName}</span>
          </div>
          <div className="wo-detail-meta">
            <span>
              <strong>Status:</strong>{' '}
              <span className={`status-badge status-${wo.status.toLowerCase()}`}>{wo.status}</span>
            </span>
            <span><strong>Produced:</strong> {wo.producedQuantity} / {wo.targetQuantity}</span>
            <span><strong>Progress:</strong> {completedSteps}/{totalSteps} steps ({progress}%)</span>
          </div>
        </div>
        <div className="wo-detail-actions">
          {renderActionButton()}
        </div>
      </div>

      {/* Downtime Section */}
      {(wo.status === 'Running' || wo.downtimeEvents.length > 0) && (
        <div className="downtime-section">
          <h3>
            Downtime
            {wo.downtimeEvents.length > 0 && (
              <span className="downtime-total"> — Total: {totalDowntimeMinutes()} min</span>
            )}
          </h3>

          {/* Start / End Downtime Controls */}
          {wo.status === 'Running' && (
            <div className="downtime-controls">
              {openDowntime ? (
                <div className="downtime-active">
                  <span className="downtime-active-label">
                    Downtime active: <strong>{openDowntime.reason}</strong>
                    {' (started '}
                    {new Date(openDowntime.startTime).toLocaleTimeString()}
                    {')'}
                  </span>
                  <button
                    className="btn btn-success"
                    disabled={downtimeLoading}
                    onClick={() => handleEndDowntime(openDowntime.id)}
                  >
                    {downtimeLoading ? 'Ending...' : 'End Downtime'}
                  </button>
                </div>
              ) : (
                <div className="downtime-start">
                  <select
                    value={downtimeReason}
                    onChange={(e) => setDowntimeReason(e.target.value)}
                    className="downtime-reason-select"
                  >
                    {DOWNTIME_REASONS.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                  <button
                    className="btn btn-warning"
                    disabled={downtimeLoading}
                    onClick={handleStartDowntime}
                  >
                    {downtimeLoading ? 'Starting...' : 'Start Downtime'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Past Downtime Events */}
          {wo.downtimeEvents.length > 0 && (
            <div className="downtime-events-list">
              {wo.downtimeEvents.map((event) => (
                <div
                  key={event.id}
                  className={`downtime-event ${!event.endTime ? 'downtime-event-open' : ''}`}
                >
                  <span className="downtime-event-reason">{event.reason}</span>
                  <span className="downtime-event-time">
                    {new Date(event.startTime).toLocaleTimeString()}
                    {event.endTime
                      ? ` — ${new Date(event.endTime).toLocaleTimeString()} (${formatDuration(event.startTime, event.endTime)})`
                      : ' — ongoing'}
                  </span>
                  <span className="downtime-event-by">by {event.createdBy}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Production Counts Section */}
      {(wo.status === 'Running' || wo.producedQuantity > 0 || wo.scrapEvents.length > 0) && (
        <div className="production-section">
          <h3>Production Counts</h3>

          <div className="production-summary">
            <div className="production-stat">
              <span className="production-stat-label">Produced</span>
              <span className="production-stat-value">{wo.producedQuantity} / {wo.targetQuantity}</span>
            </div>
            <div className="production-stat">
              <span className="production-stat-label">Total Scrap</span>
              <span className="production-stat-value">{totalScrap()}</span>
            </div>
            {yieldPercent() !== null && (
              <div className="production-stat">
                <span className="production-stat-label">Yield</span>
                <span className="production-stat-value">{yieldPercent()}%</span>
              </div>
            )}
          </div>

          {wo.status === 'Running' && (
            <div className="production-controls">
              <div className="production-control-group">
                <label>Add Produced</label>
                <div className="production-input-row">
                  <input
                    type="number"
                    min="1"
                    value={producedQty}
                    onChange={(e) => setProducedQty(parseInt(e.target.value) || 1)}
                    className="production-qty-input"
                  />
                  <button
                    className="btn btn-success"
                    disabled={producedLoading || producedQty < 1}
                    onClick={handleAddProduced}
                  >
                    {producedLoading ? 'Adding...' : 'Add Produced'}
                  </button>
                </div>
              </div>

              <div className="production-control-group">
                <label>Log Scrap</label>
                <div className="production-input-row">
                  <input
                    type="number"
                    min="1"
                    value={scrapQty}
                    onChange={(e) => setScrapQty(parseInt(e.target.value) || 1)}
                    className="production-qty-input"
                  />
                  <input
                    type="text"
                    placeholder="Reason (optional)"
                    value={scrapReason}
                    onChange={(e) => setScrapReason(e.target.value)}
                    className="scrap-reason-input"
                  />
                  <button
                    className="btn btn-warning"
                    disabled={scrapLoading || scrapQty < 1}
                    onClick={handleLogScrap}
                  >
                    {scrapLoading ? 'Logging...' : 'Log Scrap'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Scrap Events List */}
          {wo.scrapEvents.length > 0 && (
            <div className="scrap-events-list">
              <h4>Scrap Events</h4>
              {wo.scrapEvents.map((event) => (
                <div key={event.id} className="scrap-event">
                  <span className="scrap-event-qty">{event.quantity} units</span>
                  <span className="scrap-event-reason">{event.reason || 'No reason'}</span>
                  <span className="scrap-event-time">
                    {new Date(event.createdAt).toLocaleTimeString()}
                  </span>
                  <span className="scrap-event-by">by {event.createdBy}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Steps list */}
      <div className="steps-section">
        <h3>Job Steps</h3>
        <div className="steps-list">
          {wo.jobSteps.map((step) => (
            <div
              key={step.id}
              className={`step-card ${step.status === 'Complete' ? 'step-complete' : ''}`}
            >
              <div className="step-header">
                <span className="step-sequence">{step.sequence}</span>
                <span className="step-name">{step.name}</span>
                <span className={`status-badge status-${step.status === 'Complete' ? 'completed' : 'planned'}`}>
                  {step.status}
                </span>
              </div>

              {step.status === 'Complete' && (
                <div className="step-completed-info">
                  Completed by {step.completedBy}
                  {step.completedTime && ` at ${new Date(step.completedTime).toLocaleTimeString()}`}
                  {step.notes && <span className="step-notes"> — {step.notes}</span>}
                </div>
              )}

              {step.status === 'Pending' && wo.status === 'Running' && (
                <div className="step-actions">
                  <input
                    type="text"
                    placeholder="Notes (optional)"
                    value={stepNotes[step.id] || ''}
                    onChange={(e) =>
                      setStepNotes((prev) => ({ ...prev, [step.id]: e.target.value }))
                    }
                    className="step-notes-input"
                  />
                  <button
                    className="btn btn-primary"
                    disabled={completingStep === step.id}
                    onClick={() => handleCompleteStep(step.id)}
                  >
                    {completingStep === step.id ? 'Saving...' : 'Complete Step'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Audit Log */}
      {wo.auditLogs && wo.auditLogs.length > 0 && (
        <div className="audit-section">
          <div className="audit-toggle" onClick={() => setAuditOpen(!auditOpen)}>
            <h3>Audit Log ({wo.auditLogs.length})</h3>
            <span className={`audit-toggle-icon ${auditOpen ? 'open' : ''}`}>&#9660;</span>
          </div>
          {auditOpen && (
            <div className="audit-timeline">
              {wo.auditLogs.map((log) => (
                <div key={log.id} className="audit-entry">
                  <span className="audit-action">{log.action.replace(/_/g, ' ')}</span>
                  <span className="audit-detail">{log.detail || ''}</span>
                  <span className="audit-meta">
                    {log.performedBy && `${log.performedBy} \u2022 `}
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {confirmAction && confirmAction.type === 'complete' && (
        <ConfirmDialog
          title="Complete Work Order"
          message={`Are you sure you want to mark ${wo.woNumber} as completed? This action cannot be undone.`}
          confirmLabel="Complete"
          confirmClass="btn-success"
          onConfirm={() => { setConfirmAction(null); handleStatusAction('Completed') }}
          onCancel={() => setConfirmAction(null)}
        />
      )}

      {confirmAction && confirmAction.type === 'cancel' && (
        <ConfirmDialog
          title="Cancel Work Order"
          message={`Are you sure you want to cancel ${wo.woNumber}? This will stop all work on this order.`}
          confirmLabel="Cancel Work Order"
          confirmClass="btn-danger"
          onConfirm={() => { setConfirmAction(null); handleStatusAction('Cancelled') }}
          onCancel={() => setConfirmAction(null)}
        />
      )}
    </div>
  )
}
