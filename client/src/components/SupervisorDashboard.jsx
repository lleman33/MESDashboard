import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import './SupervisorDashboard.css';

function SupervisorDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [shiftSummary, setShiftSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);

  const fetchDashboard = () => {
    fetch('/api/dashboard')
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load dashboard');
        return res.json();
      })
      .then((d) => {
        setData(d);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchDashboard();
    const interval = setInterval(fetchDashboard, 15000);
    return () => clearInterval(interval);
  }, []);

  if (loading) return <div className="dashboard-loading">Loading dashboard...</div>;
  if (error) return <div className="dashboard-error">Error: {error}</div>;

  const fetchShiftSummary = (withAi = false) => {
    if (withAi) setAiLoading(true);
    else setSummaryLoading(true);

    const url = withAi ? '/api/shift-summary?ai=true' : '/api/shift-summary';
    fetch(url)
      .then((res) => res.json())
      .then((d) => {
        setShiftSummary((prev) => ({
          ...prev,
          templateSummary: d.templateSummary,
          ...(withAi ? { aiSummary: d.aiSummary, aiError: d.aiError } : {}),
        }));
      })
      .catch(() => {})
      .finally(() => {
        setSummaryLoading(false);
        setAiLoading(false);
      });
  };

  const statusOrder = ['Planned', 'Running', 'Paused', 'Completed', 'Cancelled'];
  const statusColors = {
    Planned: '#6b7280',
    Running: '#22c55e',
    Paused: '#f59e0b',
    Completed: '#3b82f6',
    Cancelled: '#ef4444',
  };

  const maxStatusCount = Math.max(...statusOrder.map((s) => data.wosByStatus[s] || 0), 1);

  const formatTime = (isoStr) => {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const eventIcon = (type) => {
    switch (type) {
      case 'step_complete': return '\u2705';
      case 'downtime_start': return '\u26A0\uFE0F';
      case 'downtime_end': return '\u2714\uFE0F';
      case 'wo_start': return '\u25B6\uFE0F';
      case 'wo_complete': return '\uD83C\uDFC1';
      default: return '\u2022';
    }
  };

  return (
    <div className="dashboard">
      <div className="dashboard-header">
        <h2>Supervisor Dashboard</h2>
        <Link to="/workorders" className="btn-link">View Work Order Board</Link>
      </div>

      <div className="kpi-grid">
        <div className="kpi-tile kpi-active">
          <div className="kpi-value">{data.activeCount}</div>
          <div className="kpi-label">Active WOs</div>
          <div className="kpi-sublabel">Running + Paused</div>
        </div>
        <div className="kpi-tile kpi-completed">
          <div className="kpi-value">{data.completedToday}</div>
          <div className="kpi-label">Completed Today</div>
        </div>
        <div className="kpi-tile kpi-downtime">
          <div className="kpi-value">{data.downtimeMinutesToday}<span className="kpi-unit">min</span></div>
          <div className="kpi-label">Downtime Today</div>
        </div>
        <div className="kpi-tile kpi-scrap">
          <div className="kpi-value">{data.scrapToday}</div>
          <div className="kpi-label">Scrap Today</div>
          <div className="kpi-sublabel">units</div>
        </div>
        {data.oee && (
          <div className="kpi-tile kpi-oee">
            <div className="kpi-value">{data.oee.overall}<span className="kpi-unit">%</span></div>
            <div className="kpi-label">OEE</div>
            <div className="kpi-sublabel">A:{data.oee.availability}% P:{data.oee.performance}% Q:{data.oee.quality}%</div>
          </div>
        )}
      </div>

      <div className="dashboard-panels">
        <div className="panel chart-panel">
          <h3>Work Orders by Status</h3>
          <div className="bar-chart">
            {statusOrder.map((status) => {
              const count = data.wosByStatus[status] || 0;
              const widthPct = (count / maxStatusCount) * 100;
              return (
                <div key={status} className="bar-row">
                  <div className="bar-label">{status}</div>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: statusColors[status],
                      }}
                    />
                  </div>
                  <div className="bar-count">{count}</div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="panel events-panel">
          <h3>Recent Activity</h3>
          {data.recentEvents.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">{'\u{1F4AC}'}</div>
              <div className="empty-state-title">No Recent Activity</div>
              <div className="empty-state-desc">Events will appear here as work orders are executed.</div>
            </div>
          ) : (
            <ul className="events-list">
              {data.recentEvents.map((evt, i) => (
                <li key={i} className="event-item">
                  <span className="event-icon">{eventIcon(evt.type)}</span>
                  <div className="event-content">
                    <div className="event-desc">{evt.description}</div>
                    <div className="event-meta">
                      {formatTime(evt.time)}
                      {evt.by && <span> — {evt.by}</span>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="panel shift-summary-panel">
        <h3>Shift Summary</h3>
        <div className="shift-summary-actions">
          <button
            className="btn-summary"
            onClick={() => fetchShiftSummary(false)}
            disabled={summaryLoading}
          >
            {summaryLoading ? 'Generating...' : 'Generate Shift Summary'}
          </button>
          <button
            className="btn-summary btn-ai"
            onClick={() => fetchShiftSummary(true)}
            disabled={aiLoading}
          >
            {aiLoading ? 'Generating AI Summary...' : 'Generate AI Summary'}
          </button>
        </div>

        {shiftSummary?.templateSummary && (
          <div className="summary-block template-block">
            <div className="summary-block-label">Template Summary</div>
            <pre className="summary-text">{shiftSummary.templateSummary}</pre>
          </div>
        )}

        {shiftSummary?.aiSummary && (
          <div className="summary-block ai-block">
            <div className="summary-block-label">AI Summary</div>
            <div className="summary-text">{shiftSummary.aiSummary}</div>
          </div>
        )}

        {shiftSummary?.aiError && (
          <div className="summary-warning">{shiftSummary.aiError}</div>
        )}
      </div>
    </div>
  );
}

export default SupervisorDashboard;
