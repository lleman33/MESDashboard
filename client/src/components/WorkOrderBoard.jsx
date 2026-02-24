import React, { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import CreateWorkOrderModal from './CreateWorkOrderModal'

function WorkOrderBoard() {
  const [workOrders, setWorkOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [showCreate, setShowCreate] = useState(false)

  // Filters
  const [statusFilter, setStatusFilter] = useState('')
  const [lineFilter, setLineFilter] = useState('')
  const [skuSearch, setSkuSearch] = useState('')

  // Drag state
  const dragItem = useRef(null)
  const dragOverItem = useRef(null)
  const [draggingId, setDraggingId] = useState(null)
  const [dragOverId, setDragOverId] = useState(null)

  // Reorder reason modal
  const [pendingReorder, setPendingReorder] = useState(null) // { reordered, movedWo, direction, positions }
  const [reorderReason, setReorderReason] = useState('')

  // Confirmation banner after reorder
  const [reorderConfirm, setReorderConfirm] = useState(null) // { woId, woNumber, direction, positions, reason }

  const fetchWorkOrders = async () => {
    try {
      const res = await fetch('/api/workorders')
      if (!res.ok) throw new Error('Failed to fetch work orders')
      const data = await res.json()
      setWorkOrders(data)
      setError(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchWorkOrders()
  }, [])

  const getProgress = (wo) => {
    if (!wo.jobSteps || wo.jobSteps.length === 0) return 0
    const completed = wo.jobSteps.filter((s) => s.status === 'Complete').length
    return Math.round((completed / wo.jobSteps.length) * 100)
  }

  const getStatusClass = (status) => {
    const map = {
      Planned: 'status-planned',
      Running: 'status-running',
      Paused: 'status-paused',
      Completed: 'status-completed',
      Cancelled: 'status-cancelled',
    }
    return map[status] || ''
  }

  // Get unique lines for filter dropdown
  const uniqueLines = [...new Set(workOrders.map((wo) => wo.line))].sort()

  // Check if filters are active
  const hasFilters = statusFilter || lineFilter || skuSearch

  // Apply filters
  const filtered = workOrders.filter((wo) => {
    if (statusFilter && wo.status !== statusFilter) return false
    if (lineFilter && wo.line !== lineFilter) return false
    if (skuSearch) {
      const search = skuSearch.toLowerCase()
      if (
        !wo.sku.toLowerCase().includes(search) &&
        !wo.skuDescription.toLowerCase().includes(search)
      )
        return false
    }
    return true
  })

  const handleCreated = () => {
    setShowCreate(false)
    fetchWorkOrders()
  }

  // --- Drag and Drop ---
  const handleDragStart = (e, index, woId) => {
    dragItem.current = index
    setDraggingId(woId)
    e.dataTransfer.effectAllowed = 'move'
  }

  const handleDragOver = (e, index, woId) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    dragOverItem.current = index
    setDragOverId(woId)
  }

  const handleDragLeave = () => {
    setDragOverId(null)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    const from = dragItem.current
    const to = dragOverItem.current

    if (from === null || to === null || from === to) {
      setDraggingId(null)
      setDragOverId(null)
      return
    }

    // Reorder the full workOrders array (not filtered)
    const reordered = [...workOrders]
    const [movedItem] = reordered.splice(from, 1)
    reordered.splice(to, 0, movedItem)

    const direction = to < from ? 'up' : 'down'
    const positions = Math.abs(from - to)

    // Show optimistic reorder and open reason modal
    setWorkOrders(reordered)
    setDraggingId(null)
    setDragOverId(null)
    dragItem.current = null
    dragOverItem.current = null
    setPendingReorder({ reordered, movedWo: movedItem, direction, positions })
    setReorderReason('')
  }

  const confirmReorder = async () => {
    if (!pendingReorder) return
    const { reordered, movedWo, direction, positions } = pendingReorder
    const reason = reorderReason.trim()
    setPendingReorder(null)

    try {
      const res = await fetch('/api/workorders/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderedIds: reordered.map((wo) => wo.id),
          reason: reason || null,
          movedWoId: movedWo.id,
        }),
      })
      if (!res.ok) throw new Error('Failed to save order')

      // Show success banner on the moved row
      setReorderConfirm({
        woId: movedWo.id,
        woNumber: movedWo.woNumber,
        direction,
        positions,
        reason: reason || null,
      })
    } catch (err) {
      setError(err.message)
      fetchWorkOrders() // revert on failure
    }
    setReorderReason('')
  }

  const cancelReorder = () => {
    setPendingReorder(null)
    setReorderReason('')
    fetchWorkOrders() // revert to original order
  }

  const handleDragEnd = () => {
    setDraggingId(null)
    setDragOverId(null)
    dragItem.current = null
    dragOverItem.current = null
  }

  const exportCSV = () => {
    const headers = ['WO Number', 'SKU', 'SKU Description', 'Line', 'Status', 'Progress %', 'Produced', 'Target']
    const rows = filtered.map((wo) => [
      wo.woNumber,
      wo.sku,
      wo.skuDescription,
      wo.line,
      wo.status,
      getProgress(wo),
      wo.producedQuantity,
      wo.targetQuantity,
    ])
    const csvContent = [headers, ...rows]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `work-orders-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  if (loading) return <div className="board-loading">Loading work orders...</div>

  // When no filters, drag operates on the full list directly
  // When filters are active, disable drag (reorder applies to full list only)
  const displayList = filtered
  const canDrag = !hasFilters

  return (
    <div className="board">
      <div className="board-header">
        <h2>Work Order Board</h2>
        <div className="action-group">
          <button className="btn btn-secondary" onClick={exportCSV} disabled={filtered.length === 0}>
            Export CSV
          </button>
          <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
            + Create Work Order
          </button>
        </div>
      </div>

      {error && <div className="board-error">{error}</div>}

      <div className="board-filters">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">All Statuses</option>
          <option value="Planned">Planned</option>
          <option value="Running">Running</option>
          <option value="Paused">Paused</option>
          <option value="Completed">Completed</option>
          <option value="Cancelled">Cancelled</option>
        </select>

        <select
          value={lineFilter}
          onChange={(e) => setLineFilter(e.target.value)}
        >
          <option value="">All Lines</option>
          {uniqueLines.map((line) => (
            <option key={line} value={line}>
              {line}
            </option>
          ))}
        </select>

        <input
          type="text"
          placeholder="Search SKU..."
          value={skuSearch}
          onChange={(e) => setSkuSearch(e.target.value)}
        />
      </div>

      {displayList.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">{workOrders.length === 0 ? '\u{1F4CB}' : '\u{1F50D}'}</div>
          <div className="empty-state-title">
            {workOrders.length === 0 ? 'No Work Orders Yet' : 'No Matches Found'}
          </div>
          <div className="empty-state-desc">
            {workOrders.length === 0
              ? 'Create your first work order to get started.'
              : 'Try adjusting your filters or search terms.'}
          </div>
        </div>
      ) : (
        <table className="wo-table">
          <thead>
            <tr>
              {canDrag && <th className="drag-col"></th>}
              <th>WO Number</th>
              <th>SKU</th>
              <th>Line</th>
              <th>Status</th>
              <th>Progress</th>
              <th>Produced / Target</th>
            </tr>
          </thead>
          <tbody>
            {displayList.map((wo, index) => {
              const progress = getProgress(wo)
              const isConfirmed = reorderConfirm && reorderConfirm.woId === wo.id
              const colSpan = canDrag ? 7 : 6
              return (
                <React.Fragment key={wo.id}>
                  <tr
                    className={`${draggingId === wo.id ? 'dragging' : ''} ${dragOverId === wo.id ? 'drag-over' : ''} ${isConfirmed ? 'reorder-confirmed' : ''}`}
                    draggable={canDrag}
                    onDragStart={canDrag ? (e) => handleDragStart(e, index, wo.id) : undefined}
                    onDragOver={canDrag ? (e) => handleDragOver(e, index, wo.id) : undefined}
                    onDragLeave={canDrag ? handleDragLeave : undefined}
                    onDrop={canDrag ? handleDrop : undefined}
                    onDragEnd={canDrag ? handleDragEnd : undefined}
                  >
                    {canDrag && (
                      <td className="drag-handle" title="Drag to reorder">
                        ⠿
                      </td>
                    )}
                    <td className="wo-number">
                      <Link to={`/operator/${wo.id}`} className="wo-number-link">
                        {wo.woNumber}
                      </Link>
                    </td>
                    <td>
                      <div className="sku-cell">
                        <span className="sku-code">{wo.sku}</span>
                        <span className="sku-desc">{wo.skuDescription}</span>
                      </div>
                    </td>
                    <td>{wo.line}</td>
                    <td>
                      <span className={`status-badge ${getStatusClass(wo.status)}`}>
                        {wo.status}
                      </span>
                    </td>
                    <td>
                      <div className="progress-cell">
                        <div className="progress-bar">
                          <div
                            className="progress-fill"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                        <span className="progress-text">{progress}%</span>
                      </div>
                    </td>
                    <td>
                      {wo.producedQuantity.toLocaleString()} /{' '}
                      {wo.targetQuantity.toLocaleString()}
                    </td>
                  </tr>
                  {isConfirmed && (
                    <tr className="reorder-banner-row">
                      <td colSpan={colSpan}>
                        <div className="reorder-banner">
                          <span className="reorder-banner-icon">
                            {reorderConfirm.direction === 'up' ? '\u2B06' : '\u2B07'}
                          </span>
                          <span className="reorder-banner-text">
                            <strong>{reorderConfirm.woNumber}</strong> moved {reorderConfirm.direction} {reorderConfirm.positions} {reorderConfirm.positions === 1 ? 'position' : 'positions'}
                            {reorderConfirm.reason && (
                              <span className="reorder-banner-reason"> — {reorderConfirm.reason}</span>
                            )}
                          </span>
                          <button
                            className="reorder-banner-dismiss"
                            onClick={() => setReorderConfirm(null)}
                          >
                            &times;
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              )
            })}
          </tbody>
        </table>
      )}

      {showCreate && (
        <CreateWorkOrderModal
          onClose={() => setShowCreate(false)}
          onCreated={handleCreated}
        />
      )}

      {pendingReorder && (
        <div className="modal-overlay" onClick={cancelReorder}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Reason for Reorder</h3>
              <button className="modal-close" onClick={cancelReorder}>&times;</button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); confirmReorder() }}>
              <div style={{ padding: '1.25rem' }}>
                <p style={{ margin: '0 0 0.75rem', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                  Why is <strong>{pendingReorder.movedWo.woNumber}</strong> being reprioritized?
                </p>
                <div className="form-group">
                  <label>Reason</label>
                  <input
                    type="text"
                    value={reorderReason}
                    onChange={(e) => setReorderReason(e.target.value)}
                    placeholder="e.g. Customer priority change, line scheduling..."
                    autoFocus
                  />
                </div>
                <div className="form-actions">
                  <button type="button" className="btn btn-secondary" onClick={cancelReorder}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary">
                    Confirm
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export default WorkOrderBoard
