const DEFAULT_WIDTH_DOTS = 576 // 384 = common 58mm printer, 576 = 80mm printer
const FONT_STACK = '"Noto Sans Tamil", sans-serif'
const DEFAULT_TEMPLE_ADDRESS = 'கம்பன் கோட்டம், இல. 11, இராமகிருஷ்ண தோட்டம், கொழும்பு-06'

async function ensureFontLoaded() {
  await Promise.all([
    document.fonts.load(`bold 28px ${FONT_STACK}`),
    document.fonts.load(`28px ${FONT_STACK}`),
    document.fonts.load(`bold 44px ${FONT_STACK}`)
  ])
  await document.fonts.ready
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text).split(' ')
  const lines = []
  let current = ''
  for (const word of words) {
    const test = current ? current + ' ' + word : word
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current)
      current = word
    } else {
      current = test
    }
  }
  if (current) lines.push(current)
  return lines
}

function formatMoney(amount) {
  return `LKR ${Number(amount).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

async function renderReceiptCanvas(fields, widthDots) {
  await ensureFontLoaded()

  const margin = 14
  const contentWidth = widthDots - margin * 2

  const scratch = document.createElement('canvas')
  scratch.width = widthDots
  scratch.height = 2200
  const ctx = scratch.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, scratch.width, scratch.height)
  ctx.fillStyle = '#000'
  ctx.textBaseline = 'top'

  let y = 18

  function center(text, font, lineHeight) {
    if (!text) return
    ctx.font = font
    ctx.textAlign = 'center'
    for (const line of wrapText(ctx, text, contentWidth)) {
      ctx.fillText(line, widthDots / 2, y)
      y += lineHeight
    }
  }

  function left(text, font, lineHeight) {
    if (!text) return
    ctx.font = font
    ctx.textAlign = 'left'
    for (const line of wrapText(ctx, text, contentWidth)) {
      ctx.fillText(line, margin, y)
      y += lineHeight
    }
  }

  function divider() {
    y += 6
    ctx.fillRect(margin, y, contentWidth, 2)
    y += 12
  }

  const templeBold = `bold 26px ${FONT_STACK}`
  const templeAddress = `18px ${FONT_STACK}`
  const ticketBold = `bold 30px ${FONT_STACK}`
  const ticketTamil = `bold 27px ${FONT_STACK}`
  const sectionHeading = `bold 24px ${FONT_STACK}`
  const label = `22px ${FONT_STACK}`
  const priceFont = `bold 46px ${FONT_STACK}`
  const footer = `22px ${FONT_STACK}`

  center(fields.templeNameTamil, templeBold, 34)
  center(fields.templeAddress || DEFAULT_TEMPLE_ADDRESS, templeAddress, 24)
  divider()

  if (fields.kind === 'donation') {
    center('DONATION RECEIPT', sectionHeading, 30)
    center('நன்கொடை ரசீது', ticketTamil, 32)
    divider()

    center(fields.ticketName, ticketBold, 36)
    center(fields.ticketNameTamil, ticketTamil, 32)
    divider()

    left(`Receipt No / ரசீது எண்: ${fields.receiptNo}`, label, 28)
    left(`Date / தேதி: ${fields.dateStr}`, label, 28)
    left(`Time / நேரம்: ${fields.timeStr}`, label, 28)
    divider()

    left(`Donor / நன்கொடையாளர்: ${fields.name}`, label, 28)
    if (fields.donorAddress) {
      left(`Address / முகவரி: ${fields.donorAddress.replace(/\n+/g, ', ')}`, label, 28)
    }
    if (fields.phone) {
      left(`Phone / தொலைபேசி: ${fields.phone}`, label, 28)
    }
    left(`Received by / பெற்றவர்: ${fields.operator}`, label, 28)
    divider()

    center(formatMoney(fields.price), priceFont, 56)
    divider()

    center('May the Goddess bless you', footer, 28)
    center('தேவியின் அருள் உங்களுக்கு கிடைக்கட்டும்', footer, 30)
  } else {
    center(fields.ticketName, ticketBold, 38)
    center(fields.ticketNameTamil, ticketTamil, 34)
    divider()

    left(`Devotee / பக்தர்: ${fields.name}`, label, 28)
    if (fields.nakshatra) {
      left(`Nakshatra / நட்சத்திரம்: ${fields.nakshatra}`, label, 28)
    }
    if (fields.phone) {
      left(`Phone / தொலைபேசி: ${fields.phone}`, label, 28)
    }
    divider()

    left(`Receipt No / ரசீது எண்: ${fields.receiptNo}`, label, 28)
    left(`Date / தேதி: ${fields.dateStr}`, label, 28)
    left(`Time / நேரம்: ${fields.timeStr}`, label, 28)
    left(`Operator / நடத்துபவர்: ${fields.operator}`, label, 28)
    divider()

    center(formatMoney(fields.price), priceFont, 56)
    divider()

    center('Thank you / நன்றி', footer, 30)
  }
  y += 24

  const finalHeight = Math.ceil(y / 8) * 8
  const final = document.createElement('canvas')
  final.width = widthDots
  final.height = finalHeight
  final.getContext('2d').drawImage(scratch, 0, 0)
  return final
}

// Sent as several short GS v 0 bands (not one tall image) so printers with
// small buffers do not choke on long receipts such as donation receipts.
const BAND_ROWS = 128

function canvasToRasterBytes(canvas, { threshold = 200 } = {}) {
  const { width, height } = canvas
  const ctx = canvas.getContext('2d')
  const { data } = ctx.getImageData(0, 0, width, height)
  const bytesPerRow = width / 8
  const parts = []

  for (let top = 0; top < height; top += BAND_ROWS) {
    const rows = Math.min(BAND_ROWS, height - top)
    const header = new Uint8Array([
      0x1d, 0x76, 0x30, 0x00,
      bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff,
      rows & 0xff, (rows >> 8) & 0xff
    ])
    const body = new Uint8Array(bytesPerRow * rows)
    let idx = 0
    for (let yy = top; yy < top + rows; yy++) {
      for (let xByte = 0; xByte < bytesPerRow; xByte++) {
        let byte = 0
        for (let bit = 0; bit < 8; bit++) {
          const xx = xByte * 8 + bit
          const px = (yy * width + xx) * 4
          const luminance = data[px] * 0.299 + data[px + 1] * 0.587 + data[px + 2] * 0.114
          if (data[px + 3] > 0 && luminance < threshold) {
            byte |= 1 << (7 - bit)
          }
        }
        body[idx++] = byte
      }
    }
    parts.push(header, body)
  }

  const total = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(total)
  let off = 0
  for (const part of parts) {
    out.set(part, off)
    off += part.length
  }
  return out
}

export async function buildBilingualTicketReceipt({
  templeName = 'Sri Aishwarya Lakshmi Temple, Colombo',
  templeNameTamil = 'ஸ்ரீ ஐஸ்வர்ய லக்ஷ்மி திருக்கோயில், கொழும்பு',
  templeAddress = DEFAULT_TEMPLE_ADDRESS,
  ticketName,
  ticketNameTamil,
  kind = 'puja',
  price,
  receiptNo,
  dateStr,
  timeStr,
  operator,
  name,
  nakshatra,
  phone,
  donorAddress,
  widthDots = DEFAULT_WIDTH_DOTS
}) {
  const canvas = await renderReceiptCanvas(
    {
      templeName,
      templeNameTamil,
      templeAddress,
      ticketName,
      ticketNameTamil,
      kind,
      price,
      receiptNo,
      dateStr,
      timeStr,
      operator,
      name,
      nakshatra,
      phone,
      donorAddress
    },
    widthDots
  )
  const imageBytes = canvasToRasterBytes(canvas)
  const init = new Uint8Array([0x1b, 0x40])
  const feedAndCut = new Uint8Array([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x01])

  const combined = new Uint8Array(init.length + imageBytes.length + feedAndCut.length)
  combined.set(init, 0)
  combined.set(imageBytes, init.length)
  combined.set(feedAndCut, init.length + imageBytes.length)
  return combined
}
