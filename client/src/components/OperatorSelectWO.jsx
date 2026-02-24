import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'

export default function OperatorSelectWO() {
  const [workOrders, setWorkOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [operatorName, setOperatorName] = useState(
    () => localStorage.getItem('operatorName') || ''
  )
  const navigate = useNavigate()
  const firstButtonRef = useRef(null)

  useEffect(() => {
    fetch('/api/workorders')
      .then((res) => res.json())
      .then((data) => {
        const active = data.filter((wo) =>
          ['Planned', 'Running', 'Paused'].includes(wo.status)
        )
        setWorkOrders(active)
        setLoading(false)
      })
      .catch((err) => {
        setError(err.message)
        setLoading(false)
      })
  }, [])

  const handleNameChange = (e) => {
    setOperatorName(e.target.value)
    localStorage.setItem('operatorName', e.target.value)
  }

  const handleSelect = (woId) => {
    if (!operatorName.trim()) return
    navigate(`/operator/${woId}?operator=${encodeURIComponent(operatorName.trim())}`)
  }

  const getProgress = (wo) => {
    if (!wo.jobSteps || wo.jobSteps.length === 0) return 0
    const done = wo.jobSteps.filter((s) => s.status === 'Complete').length
    return Math.round((done / wo.jobSteps.length) * 100)
  }

  return (
    <div>
      <div className="board-header">
        <h2>Operator Console</h2>
      </div>

      <div className="operator-name-input">
        <label htmlFor="operatorName">Your Name</label>
        <input
          id="operatorName"
          type="text"
          placeholder="Enter your name to begin..."
          value={operatorName}
          onChange={handleNameChange}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && firstButtonRef.current) {
              firstButtonRef.current.focus()
            }
          }}
        />
      </div>

      {!operatorName.trim() && (
        <div className="empty-state">
          <div className="empty-state-icon">{'\u{1F464}'}</div>
          <div className="empty-state-title">Enter Your Name</div>
          <div className="empty-state-desc">Type your name above to see available work orders.</div>
        </div>
      )}

      {operatorName.trim() && loading && (
        <p className="board-loading">Loading work orders...</p>
      )}

      {error && <p className="board-error">{error}</p>}

      {operatorName.trim() && !loading && workOrders.length === 0 && (
        <div className="empty-state">
          <div className="empty-state-icon">{'\u{1F4ED}'}</div>
          <div className="empty-state-title">No Active Work Orders</div>
          <div className="empty-state-desc">All work orders are completed or cancelled. Ask a supervisor to create a new one.</div>
        </div>
      )}

      {operatorName.trim() && !loading && workOrders.length > 0 && (
        <table className="wo-table">
          <thead>
            <tr>
              <th>WO Number</th>
              <th>SKU</th>
              <th>Line</th>
              <th>Status</th>
              <th>Progress</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {workOrders.map((wo, i) => {
              const progress = getProgress(wo)
              return (
                <tr key={wo.id}>
                  <td className="wo-number">{wo.woNumber}</td>
                  <td>
                    <div className="sku-cell">
                      <span className="sku-code">{wo.sku}</span>
                      <span className="sku-desc">{wo.skuDescription}</span>
                    </div>
                  </td>
                  <td>{wo.line}</td>
                  <td>
                    <span className={`status-badge status-${wo.status.toLowerCase()}`}>
                      {wo.status}
                    </span>
                  </td>
                  <td>
                    <div className="progress-cell">
                      <div className="progress-bar">
                        <div className="progress-fill" style={{ width: `${progress}%` }} />
                      </div>
                      <span className="progress-text">{progress}%</span>
                    </div>
                  </td>
                  <td>
                    <button
                      ref={i === 0 ? firstButtonRef : undefined}
                      className="btn btn-primary"
                      onClick={() => handleSelect(wo.id)}
                    >
                      Open
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
