import { useEffect, useState } from 'react'
import { collection, doc, getDocs, query, where, orderBy, limit, writeBatch, Timestamp } from 'firebase/firestore'
import { db } from '../firebase'

function todayStr() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// One-time admin tool: deletes every sale created BEFORE the chosen date.
export default function ClearTrialData() {
  const [cutoff, setCutoff] = useState(todayStr())
  const [found, setFound] = useState(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [recent, setRecent] = useState([])
  const [picked, setPicked] = useState({})

  async function loadRecent() {
    const snap = await getDocs(query(collection(db, 'sales'), orderBy('createdAt', 'desc'), limit(150)))
    setRecent(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    setPicked({})
  }

  useEffect(() => {
    loadRecent().catch((e) => setMessage('Error: ' + e.message))
  }, [])

  const pickedIds = Object.keys(picked).filter((k) => picked[k])

  async function handleDeletePicked() {
    if (!pickedIds.length) return
    if (!confirm(`Permanently delete ${pickedIds.length} selected receipts? This cannot be undone.`)) return
    setBusy(true)
    try {
      const batch = writeBatch(db)
      pickedIds.forEach((id) => batch.delete(doc(db, 'sales', id)))
      await batch.commit()
      setMessage(`Deleted ${pickedIds.length} receipts.`)
      await loadRecent()
    } catch (e) {
      setMessage('Error: ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  function cutoffTs() {
    const [y, m, d] = cutoff.split('-').map(Number)
    return Timestamp.fromDate(new Date(y, m - 1, d, 0, 0, 0))
  }

  async function handleCount() {
    setBusy(true)
    setMessage('')
    try {
      const snap = await getDocs(query(collection(db, 'sales'), where('createdAt', '<', cutoffTs())))
      setFound(snap.size)
      setMessage(`${snap.size} receipts dated before ${cutoff} found. Nothing deleted yet.`)
    } catch (e) {
      setMessage('Error: ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!found) return
    if (!confirm(`Permanently delete ${found} receipts dated before ${cutoff}? This cannot be undone.`)) return
    setBusy(true)
    try {
      const snap = await getDocs(query(collection(db, 'sales'), where('createdAt', '<', cutoffTs())))
      let deleted = 0
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(db)
        snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref))
        await batch.commit()
        deleted += Math.min(400, snap.docs.length - i)
      }
      setFound(null)
      setMessage(`Deleted ${deleted} receipts.`)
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
        Deletes all receipts created before the date below. Receipts from that date onwards are kept.
      </p>
      <input
        type="date"
        value={cutoff}
        onChange={(e) => {
          setCutoff(e.target.value)
          setFound(null)
        }}
        className="border rounded-lg px-3 py-2 mb-4 block"
      />
      <div className="flex gap-3">
        <button onClick={handleCount} disabled={busy} className="px-4 py-2 rounded-lg bg-temple-maroon text-white font-medium">
          1. Count
        </button>
        <button
          onClick={handleDelete}
          disabled={busy || !found}
          className="px-4 py-2 rounded-lg bg-red-700 text-white font-medium disabled:opacity-40"
        >
          2. Delete {found ? found : ''}
        </button>
      </div>
      {message && <p className="mt-4 text-sm">{message}</p>}

      <h2 className="text-lg font-bold text-temple-maroon mt-8 mb-1">Delete selected receipts</h2>
      <p className="text-sm text-gray-500 mb-3">Latest 150 receipts. Tick the ones to remove.</p>
      <div className="flex gap-3 mb-3 text-sm">
        <button
          onClick={() => {
            const m = {}
            recent.forEach((r) => {
              if (!r.printed) m[r.id] = true
            })
            setPicked(m)
          }}
          className="underline text-temple-maroon"
        >
          Select all NOT printed
        </button>
        <button onClick={() => setPicked({})} className="underline text-gray-500">
          Clear selection
        </button>
      </div>
      <div className="bg-white rounded-xl border divide-y">
        {recent.map((r) => (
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
                {r.printed ? 'Printed' : <b className="text-red-700">NOT printed</b>}
              </span>
            </span>
          </label>
        ))}
      </div>
      <button
        onClick={handleDeletePicked}
        disabled={busy || !pickedIds.length}
        className="mt-4 px-4 py-2 rounded-lg bg-red-700 text-white font-medium disabled:opacity-40"
      >
        Delete {pickedIds.length} selected
      </button>
    </div>
  )
}
