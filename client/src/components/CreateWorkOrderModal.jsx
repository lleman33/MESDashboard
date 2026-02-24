import { useState, useEffect } from 'react'

function CreateWorkOrderModal({ onClose, onCreated }) {
  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose])
  const [form, setForm] = useState({
    woNumber: '',
    sku: '',
    skuDescription: '',
    line: '',
    targetQuantity: '',
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)

    try {
      const res = await fetch('/api/workorders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          targetQuantity: parseInt(form.targetQuantity),
        }),
      })

      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || 'Failed to create work order')
      }

      onCreated()
    } catch (err) {
      setError(err.message)
      setSubmitting(false)
    }
  }

  const isValid =
    form.woNumber &&
    form.sku &&
    form.skuDescription &&
    form.line &&
    form.targetQuantity &&
    parseInt(form.targetQuantity) > 0

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Create Work Order</h3>
          <button className="modal-close" onClick={onClose}>
            &times;
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {error && <div className="form-error">{error}</div>}

          <div className="form-group">
            <label htmlFor="woNumber">WO Number</label>
            <input
              id="woNumber"
              name="woNumber"
              type="text"
              placeholder="e.g. WO-10001"
              value={form.woNumber}
              onChange={handleChange}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="sku">SKU</label>
            <input
              id="sku"
              name="sku"
              type="text"
              placeholder="e.g. WW-BABY-80CT"
              value={form.sku}
              onChange={handleChange}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="skuDescription">SKU Description</label>
            <input
              id="skuDescription"
              name="skuDescription"
              type="text"
              placeholder="e.g. Baby Wipes 80-count"
              value={form.skuDescription}
              onChange={handleChange}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="line">Line</label>
            <input
              id="line"
              name="line"
              type="text"
              placeholder="e.g. Line 1"
              value={form.line}
              onChange={handleChange}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="targetQuantity">Target Quantity</label>
            <input
              id="targetQuantity"
              name="targetQuantity"
              type="number"
              min="1"
              placeholder="e.g. 500"
              value={form.targetQuantity}
              onChange={handleChange}
              required
            />
          </div>

          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!isValid || submitting}
            >
              {submitting ? 'Creating...' : 'Create Work Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default CreateWorkOrderModal
