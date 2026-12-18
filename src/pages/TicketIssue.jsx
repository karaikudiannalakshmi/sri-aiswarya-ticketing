import { useEffect, useState } from 'react'
import { fetchTicketTypes, allowsQuantity, recordSale, markSalePrinted, lookupDevoteesByPhone } from '../lib/tickets'
import {
  connect as connectPrinter,
  disconnect as disconnectPrinter,
  isConnected,
  availableTransports,
  getTransport,
  printBytes,
  getPaperWidthDots,
  setPaperWidthDots
} from '../lib/printer'
import { buildBilingualTicketReceipt } from '../lib/receiptImage'
import { printReceiptViaSystemDialog } from '../lib/receiptSystemPrint'
import { formatCurrency } from '../lib/currency'
import { NAKSHATRAS } from '../lib/nakshatras'
import TicketButton from '../components/TicketButton'

export default function TicketIssue() {
  const [tickets, setTickets] = useState([])
  const [selected, setSelected] = useState(null)
  const [operator, setOperator] = useState(localStorage.getItem('temple_operator') || '')
  const [name, setName] = useState('')
  const [nakshatra, setNakshatra] = useState('')
  const [phone, setPhone] = useState('')
  const [phoneMatches, setPhoneMatches] = useState([])
  const [nameSource, setNameSource] = useState(null) // null | 'match' | 'new'
  const [donorAddress, setDonorAddress] = useState('')
  const [donationAmount, setDonationAmount] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [quickCode, setQuickCode] = useState('')
  const [showBrowseAll, setShowBrowseAll] = useState(false)
  const [printerName, setPrinterName] = useState(null)
  const [paperWidth, setPaperWidth] = useState(getPaperWidthDots())
  const [transports] = useState(availableTransports())
  const [busy, setBusy] = useState(false)
  const [lastSale, setLastSale] = useState(null)
  const [message, setMessage] = useState('')

  useEffect(() => {
    fetchTicketTypes().then(setTickets).catch((e) => setMessage('Could not load tickets: ' + e.message))
    if (isConnected()) setPrinterName(getTransport() === 'usb' ? 'USB Printer' : 'Bluetooth Printer')
  }, [])

  useEffect(() => {
    localStorage.setItem('temple_operator', operator)
  }, [operator])

  useEffect(() => {
    const digits = phone.replace(/\D/g, '')
    if (digits.length < 7) {
      setPhoneMatches([])
      return
    }
    const timer = setTimeout(() => {
      lookupDevoteesByPhone(phone).then((matches) => {
        setPhoneMatches(matches)
        // Only one name has ever been used with this number - fill it in
        // automatically so the operator doesn't have to tap it. They can
        // still overwrite it, or tap "New name" if this is a different person.
        if (matches.length === 1) {
          applyPhoneMatch(matches[0])
        }
      })
    }, 400)
    return () => clearTimeout(timer)
  }, [phone])

  function applyPhoneMatch(entry) {
    setName(entry.name)
    if (entry.nakshatra) setNakshatra(entry.nakshatra)
    if (entry.address) setDonorAddress(entry.address)
    setNameSource('match')
  }

  function selectPhoneMatch(entry) {
    applyPhoneMatch(entry)
  }

  function handleUseNewName() {
    setName('')
    setNakshatra('')
    setDonorAddress('')
    setNameSource('new')
  }

  function resetDetails(ticket) {
    setName('')
    setNakshatra('')
    setPhone('')
    setPhoneMatches([])
    setNameSource(null)
    setQuantity(1)
    setDonorAddress('')
    setDonationAmount(ticket.kind === 'donation' ? String(ticket.price) : '')
  }

  function handleSelectTicket(ticket) {
    setSelected(ticket)
    resetDetails(ticket)
    setQuickCode('')
  }

  function handleQuickCodeSubmit(e) {
    e.preventDefault()
    const code = quickCode.trim().toLowerCase()
    if (!code) return
    const match = tickets.find((t) => (t.serialNo || '').toLowerCase() === code)
    if (match) {
      handleSelectTicket(match)
      setMessage('')
    } else {
      setMessage(`No ticket found with serial number "${quickCode.trim()}".`)
    }
  }

  const quickMatches = (() => {
    const q = quickCode.trim().toLowerCase()
    if (!q) return []
    const matches = tickets.filter(
      (t) =>
        (t.serialNo || '').toLowerCase().startsWith(q) ||
        (t.name || '').toLowerCase().includes(q) ||
        (t.nameTamil || '').includes(quickCode.trim())
    )
    matches.sort((a, b) => {
      const aExact = (a.serialNo || '').toLowerCase() === q
      const bExact = (b.serialNo || '').toLowerCase() === q
      if (aExact !== bExact) return aExact ? -1 : 1
      const aSerial = (a.serialNo || '').toLowerCase().startsWith(q)
      const bSerial = (b.serialNo || '').toLowerCase().startsWith(q)
      if (aSerial !== bSerial) return aSerial ? -1 : 1
      const aNum = Number(a.serialNo)
      const bNum = Number(b.serialNo)
      if (!isNaN(aNum) && !isNaN(bNum)) return aNum - bNum
      return (a.serialNo || '').localeCompare(b.serialNo || '')
    })
    return matches.slice(0, 8)
  })()

  async function handleConnectPrinter(transport) {
    try {
      setMessage('')
      const printerNameResult = await connectPrinter(transport)
      setPrinterName(printerNameResult)
    } catch (e) {
      setMessage(e.message)
    }
  }

  async function handleDisconnect() {
    await disconnectPrinter()
    setPrinterName(null)
  }

  const isDonation = selected?.kind === 'donation'

  async function handleIssue() {
    if (!selected) {
      setMessage('Select a ticket first.')
      return
    }
    if (!operator.trim()) {
      setMessage('Enter operator name first.')
      return
    }
    if (!phone.trim()) {
      setMessage('Enter a phone number first.')
      return
    }
    if (!name.trim()) {
      setMessage(isDonation ? "Enter the donor's name first." : "Enter the devotee's name first.")
      return
    }
    if (isDonation && !donorAddress.trim()) {
      setMessage("Enter the donor's address first.")
      return
    }
    const qty = allowsQuantity(selected) ? Math.max(1, Math.min(99, Number(quantity) || 1)) : 1
    const finalAmount = isDonation ? Number(donationAmount) : selected.price * qty
    if (isDonation && (!finalAmount || finalAmount <= 0)) {
      setMessage('Enter a valid donation amount.')
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const sale = await recordSale({
        ticketTypeId: selected.id,
        ticketName: selected.name,
        ticketNameTamil: selected.nameTamil,
        kind: selected.kind || 'puja',
        price: finalAmount,
        quantity: qty,
        unitPrice: isDonation ? finalAmount : selected.price,
        operator: operator.trim(),
        name: name.trim(),
        nakshatra: !isDonation ? nakshatra.trim() : '',
        phone: phone.trim(),
        donorAddress: isDonation ? donorAddress.trim() : ''
      })
      setLastSale({
        ...sale,
        ticket: { ...selected, price: finalAmount },
        quantity: qty,
        unitPrice: isDonation ? finalAmount : selected.price,
        name: name.trim(),
        nakshatra: nakshatra.trim(),
        phone: phone.trim(),
        donorAddress: donorAddress.trim()
      })
      setMessage(`Issued: ${sale.receiptNo}`)
    } catch (e) {
      setMessage('Error issuing ticket: ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  function receiptFieldsFor(sale) {
    return {
      ticketName: sale.ticket.name,
      ticketNameTamil: sale.ticket.nameTamil,
      kind: sale.ticket.kind || 'puja',
      price: sale.ticket.price,
      quantity: sale.quantity || 1,
      unitPrice: sale.unitPrice || sale.ticket.price,
      receiptNo: sale.receiptNo,
      dateStr: sale.createdAt.toLocaleDateString(),
      timeStr: sale.createdAt.toLocaleTimeString(),
      operator,
      name: sale.name,
      nakshatra: sale.nakshatra,
      phone: sale.phone,
      donorAddress: sale.donorAddress
    }
  }

  async function handlePrint() {
    if (!lastSale) {
      setMessage('Issue a ticket before printing.')
      return
    }
    setBusy(true)
    setMessage('')
    try {
      if (!isConnected()) {
        throw new Error('Connect a printer first (Bluetooth or USB, above).')
      }
      const bytes = await buildBilingualTicketReceipt({
        ...receiptFieldsFor(lastSale),
        widthDots: getPaperWidthDots()
      })
      await printBytes(bytes)
      await markSalePrinted(lastSale.id)
      setMessage('Printed ' + lastSale.receiptNo)
    } catch (e) {
      setMessage('Print failed: ' + e.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSystemPrint() {
    if (!lastSale) {
      setMessage('Issue a ticket before printing.')
      return
    }
    setMessage('')
    try {
      printReceiptViaSystemDialog(receiptFieldsFor(lastSale))
      await markSalePrinted(lastSale.id)
      setMessage('Opened print dialog for ' + lastSale.receiptNo)
    } catch (e) {
      setMessage('Print failed: ' + e.message)
    }
  }

  const categories = [...new Set(tickets.map((t) => t.category))]

  return (
    <div className="min-h-screen bg-temple-cream pb-40">
      <div className="p-4 md:p-6 pb-4 border-b border-black/5">
        <h1 className="font-bold text-xl text-temple-maroon">Issue Ticket</h1>
        <p className="text-sm text-gray-500">Select a ticket, issue it, then print the receipt.</p>
      </div>

      <div className="p-4 md:p-6 space-y-4 max-w-3xl">
        <input
          value={operator}
          onChange={(e) => setOperator(e.target.value)}
          placeholder="Operator name"
          className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white"
        />

        <div className="bg-white rounded-lg px-3 py-2 border border-gray-200">
          <div className="flex items-center justify-between">
            <span className="text-sm">
              {printerName ? `Printer: ${printerName}` : 'Printer not connected'}
            </span>
            {printerName && (
              <button onClick={handleDisconnect} className="text-sm text-red-600 font-medium">
                Disconnect
              </button>
            )}
          </div>
          {!printerName && (
            <div className="flex gap-3 mt-2">
              <button
                onClick={() => handleConnectPrinter('bluetooth')}
                disabled={!transports.includes('bluetooth')}
                className="text-sm text-temple-maroon font-medium disabled:text-gray-300"
              >
                Connect Printer (Bluetooth)
              </button>
              <button
                onClick={() => handleConnectPrinter('usb')}
                disabled={!transports.includes('usb')}
                className="text-sm text-temple-maroon font-medium disabled:text-gray-300"
              >
                Connect Printer (USB)
              </button>
            </div>
          )}
          <div className="flex items-center gap-2 mt-2 pt-2 border-t border-gray-100">
            <span className="text-xs text-gray-500">Receipt width</span>
            <select
              value={paperWidth}
              onChange={(e) => {
                setPaperWidth(Number(e.target.value))
                setPaperWidthDots(Number(e.target.value))
              }}
              className="text-xs border border-gray-300 rounded px-2 py-1 bg-white"
            >
              <option value={576}>576 (full 80mm)</option>
              <option value={528}>528</option>
              <option value={512}>512</option>
              <option value={480}>480 (default)</option>
              <option value={448}>448</option>
              <option value={416}>416</option>
              <option value={384}>384 (58mm)</option>
            </select>
            <span className="text-xs text-gray-400">Lower it if the right edge is cut off</span>
          </div>
        </div>
        {transports.length === 0 && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
            This browser supports neither Bluetooth nor USB printing. Use Chrome on
            Android (Bluetooth) or Chrome/Edge on a PC (USB).
          </p>
        )}

        <form onSubmit={handleQuickCodeSubmit} className="relative">
          <div className="flex gap-2">
            <input
              value={quickCode}
              onChange={(e) => setQuickCode(e.target.value)}
              placeholder="Enter serial no. or name (e.g. A-101)"
              className="flex-1 border border-gray-300 rounded-lg px-3 py-2 bg-white"
              autoComplete="off"
            />
            <button
              type="submit"
              className="bg-temple-maroon text-white px-4 py-2 rounded-lg text-sm font-medium shrink-0"
            >
              Find
            </button>
          </div>
          {quickMatches.length > 0 && (
            <div className="mt-2 bg-white border border-gray-200 rounded-lg shadow divide-y overflow-hidden">
              {quickMatches.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelectTicket(t)}
                  className="w-full text-left px-3 py-2 flex items-center justify-between gap-3 active:bg-temple-cream"
                >
                  <span className="text-sm">
                    {t.serialNo && (
                      <span className="font-mono text-gray-400 mr-2">#{t.serialNo}</span>
                    )}
                    <span className="font-medium">{t.nameTamil || t.name}</span>
                    {t.nameTamil && <span className="text-gray-400"> · {t.name}</span>}
                  </span>
                  <span className="text-sm font-semibold text-temple-maroon shrink-0">
                    {formatCurrency(t.price)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </form>

        {selected && (
          <div className="bg-temple-maroon/5 border border-temple-maroon/20 rounded-lg px-3 py-2 text-sm">
            Selected:{' '}
            <span className="font-semibold text-base">
              {selected.nameTamil || selected.name}
            </span>
            {selected.nameTamil && <span className="text-gray-500"> · {selected.name}</span>}
            {' — '}
            <span className="font-semibold">{formatCurrency(selected.price)}</span>
          </div>
        )}

        {selected && (
          <div
            className={`bg-white rounded-xl p-4 border-2 space-y-3 ${
              isDonation ? 'border-temple-gold' : 'border-temple-maroon/30'
            }`}
          >
            <p className="text-sm font-semibold text-temple-maroon">
              {isDonation ? 'Donation details' : 'Devotee details'}
            </p>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone number"
              className="w-full border border-gray-300 rounded-lg px-3 py-2"
            />
            {phoneMatches.length > 0 && nameSource !== 'new' && (
              <div className="border border-temple-gold/50 bg-temple-cream rounded-lg p-2 space-y-1">
                {nameSource === 'match' ? (
                  <div className="flex items-center justify-between gap-2 px-1 py-1">
                    <p className="text-xs text-gray-600">
                      Filled from a previous visit:{' '}
                      <span className="font-medium text-gray-800">{name}</span>
                      {nakshatra && <span className="text-gray-400"> · {nakshatra}</span>}
                    </p>
                    <button
                      type="button"
                      onClick={handleUseNewName}
                      className="text-xs text-temple-maroon font-medium underline shrink-0"
                    >
                      Not them? New name
                    </button>
                  </div>
                ) : (
                  <>
                    <p className="text-xs text-gray-500 px-1">
                      {phoneMatches.length === 1
                        ? 'Found under this number:'
                        : 'Found under this number - tap to fill in:'}
                    </p>
                    {phoneMatches.map((entry, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => selectPhoneMatch(entry)}
                        className="w-full text-left bg-white rounded-lg px-3 py-2 text-sm border border-gray-200 active:scale-95 transition"
                      >
                        <span className="font-medium">{entry.name}</span>
                        {entry.nakshatra && (
                          <span className="text-gray-400"> · {entry.nakshatra}</span>
                        )}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={handleUseNewName}
                      className="w-full text-left text-temple-maroon text-sm font-medium px-3 py-2"
                    >
                      + Add new name for this number
                    </button>
                  </>
                )}
              </div>
            )}
            {nameSource === 'new' && phoneMatches.length > 0 && (
              <button
                type="button"
                onClick={() => setNameSource(null)}
                className="text-xs text-temple-maroon font-medium underline px-1"
              >
                Use a saved name for this number instead
              </button>
            )}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isDonation ? "Donor's name" : "Devotee's name"}
              className="w-full border border-gray-300 rounded-lg px-3 py-2"
            />
            {!isDonation && (
              <select
                value={nakshatra}
                onChange={(e) => setNakshatra(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-800"
              >
                <option value="">Nakshatra (birth star) - optional</option>
                {NAKSHATRAS.map((n) => (
                  <option key={n.ta} value={n.ta}>
                    {n.ta} · {n.en}
                  </option>
                ))}
              </select>
            )}
            {isDonation && (
              <textarea
                value={donorAddress}
                onChange={(e) => setDonorAddress(e.target.value)}
                placeholder="Donor's address"
                rows={2}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 resize-none"
              />
            )}
            {allowsQuantity(selected) && (
              <div className="flex items-center gap-3">
                <span className="text-sm text-gray-500">Quantity / எண்ணிக்கை</span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, Number(q) - 1))}
                  className="w-10 h-10 rounded-lg border border-gray-300 text-xl font-bold"
                >
                  -
                </button>
                <input
                  type="number"
                  min="1"
                  max="99"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-16 text-center border border-gray-300 rounded-lg px-2 py-2 text-lg font-semibold"
                />
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(99, Number(q) + 1))}
                  className="w-10 h-10 rounded-lg border border-gray-300 text-xl font-bold"
                >
                  +
                </button>
                <span className="text-sm font-semibold text-temple-maroon">
                  = {formatCurrency(selected.price * (Math.max(1, Number(quantity) || 1)))}
                </span>
              </div>
            )}
            {isDonation && (
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-500">Amount</span>
                <input
                  type="number"
                  value={donationAmount}
                  onChange={(e) => setDonationAmount(e.target.value)}
                  className="flex-1 border border-gray-300 rounded-lg px-3 py-2"
                />
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowBrowseAll((v) => !v)}
          className="text-sm text-temple-maroon font-medium underline"
        >
          {showBrowseAll ? 'Hide full list' : `Browse all tickets (${tickets.length})`}
        </button>

        {showBrowseAll &&
          categories.map((cat) => (
            <div key={cat}>
              <h2 className="text-sm font-semibold text-gray-500 uppercase mb-2">{cat}</h2>
              <div className="grid grid-cols-2 gap-3">
                {tickets
                  .filter((t) => t.category === cat)
                  .map((t) => (
                    <TicketButton
                      key={t.id}
                      ticket={t}
                      selected={selected?.id === t.id}
                      onClick={handleSelectTicket}
                    />
                  ))}
              </div>
            </div>
          ))}

        {message && (
          <div className="text-sm bg-white border border-gray-200 rounded-lg p-3 text-gray-700">
            {message}
          </div>
        )}

        {lastSale && (
          <button
            type="button"
            onClick={handleSystemPrint}
            className="text-sm text-temple-maroon font-medium underline"
          >
            Print via System Dialog instead (regular printer, e.g. a laser/inkjet)
          </button>
        )}
      </div>

      <div className="fixed bottom-0 left-0 md:left-64 right-0 bg-white border-t border-gray-200 p-4 flex gap-3 max-w-3xl">
        <button
          onClick={handleIssue}
          disabled={busy || !selected}
          className="flex-1 bg-temple-gold text-temple-maroon font-bold rounded-xl py-4 text-lg active:scale-95 transition disabled:opacity-40"
        >
          Issue
        </button>
        <button
          onClick={handlePrint}
          disabled={busy || !lastSale}
          className="flex-1 bg-temple-maroon text-white font-bold rounded-xl py-4 text-lg active:scale-95 transition disabled:opacity-40"
        >
          Print
        </button>
      </div>
    </div>
  )
}
