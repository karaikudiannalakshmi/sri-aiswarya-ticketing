import { useState } from 'react'
import {
  collection,
  doc,
  getDocs,
  query,
  where,
  orderBy,
  writeBatch,
  Timestamp
} from 'firebase/firestore'
import { db } from '../firebase'

function todayStr() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// One-time admin tool: shows every receipt created BEFORE the chosen date,
// lets you untick any to keep, then deletes the ticked ones.
export default function ClearTrialData() {
  const [cutoff, setCutoff] = useState(todayStr())
  const [rows, setRows] = useState(null)
  const [picked, setPicked] = useState({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  function cutoffTs() {
    const [y, m, d] = cutoff.split('-').map(Number)
    return Timestamp.fromDate(new Date(y, m - 1, d, 0, 0, 0))
  }

  async function handleShow() {
    setBusy(true)
    setMessage('')
    try {
      const snap = await getDocs(
        query(collection(db, 'sales'), where('createdAt', '<', cutoffTs()), orderBy('createdAt', 'desc'))
      )
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      setRows(list)
      const all = {}
      list.forEach((r) => (all[r.id] = true))
      setPicked(all)
      setMessage(`${list.length} receipts dated before ${cutoff}. Nothing deleted yet.`)
    } catch (e) {
      setMessage('Error: ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  const pickedIds = Object.keys(picked).filter((k) => picked[k])

  async function handleDelete() {
    if (!pickedIds.length) return
    if (!confirm(`Permanently delete ${pickedIds.length} receipts? This cannot be undone.`)) return
    setBusy(true)
    try {
      for (let i = 0; i < pickedIds.length; i += 400) {
        const batch = writeBatch(db)
        pickedIds.slice(i, i + 400).forEach((id) => batch.delete(doc(db, 'sales', id)))
        await batch.commit()
      }
      setMessage(`Deleted ${pickedIds.length} receipts.`)
      setRows(null)
      setPicked({})
    } catch (e) {
      setMessage('Error: ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="p-6 max-w-2xl">
      <h1 className="text-2xl font-bold text-temple-maroon mb-1">Clear trial data</h1>
      <p className="text-sm text-gray-500 mb-4">
        Shows all receipts created before the date below. Receipts from that date onwards are never
        listed or deleted.
      </p>
      <input
        type="date"
        value={cutoff}
        onChange={(e) => {
          setCutoff(e.target.value)
          setRows(null)
        }}
        className="border rounded-lg px-3 py-2 mb-4 block"
      />
      <button
        onClick={handleShow}
        disabled={busy}
        className="px-4 py-2 rounded-lg bg-temple-maroon text-white font-medium"
      >
        Show receipts to delete
      </button>
      {message && <p className="mt-4 text-sm">{message}</p>}

      {rows && rows.length > 0 && (
        <>
          <div className="flex gap-3 my-3 text-sm">
            <button
              onClick={() => {
                const m = {}
                rows.forEach((r) => (m[r.id] = true))
                setPicked(m)
              }}
              className="underline text-temple-maroon"
            >
              Tick all
            </button>
            <button onClick={() => setPicked({})} className="underline text-gray-500">
              Untick all
            </button>
          </div>
          <div className="bg-white rounded-xl border divide-y">
            {rows.map((r) => (
              <label key={r.id} className="flex items-start gap-3 p-3 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!picked[r.id]}
                  onChange={(e) => setPicked({ ...picked, [r.id]: e.target.checked })}
                  className="mt-1"
                />
                <span className="flex-1">
                  <b>{r.receiptNo}</b> · {r.ticketName} · {r.name || '-'} · {r.price}
                  <br />
                  <span className="text-gray-500">
                    {r.createdAt?.toDate ? r.createdAt.toDate().toLocaleString() : ''}
                    {' · '}
                    {r.printed ? 'Printed' : 'Not printed'}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <button
            onClick={handleDelete}
            disabled={busy || !pickedIds.length}
            className="mt-4 px-4 py-2 rounded-lg bg-red-700 text-white font-medium disabled:opacity-40"
          >
            Delete {pickedIds.length} ticked receipts
          </button>
        </>
      )}
    </div>
  )
}
