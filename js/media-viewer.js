const mediaViewerEl = document.getElementById('mediaViewer')
const mediaImageEl = document.getElementById('mediaImage')
const mediaVideoEl = document.getElementById('mediaVideo')

let currentMediaKind = null
let mediaZoom = 1
let mediaPanX = 0
let mediaPanY = 0
let draggingMedia = false
let dragStartX = 0
let dragStartY = 0
let dragStartPanX = 0
let dragStartPanY = 0

function getMediaKind(filePath) {
    const lowerPath = String(filePath || '').toLowerCase()
    if (/\.(png|gif)$/.test(lowerPath)) return 'image'
    if (/\.(mp4|webm|mov|m4v|ogv|mkv)$/.test(lowerPath)) return 'video'
    return null
}

function getActiveMediaElement() {
    if (currentMediaKind === 'image') return mediaImageEl
    if (currentMediaKind === 'video') return mediaVideoEl
    return null
}

function applyMediaTransform() {
    const element = getActiveMediaElement()
    if (element) element.style.transform = `translate(${mediaPanX}px, ${mediaPanY}px) scale(${mediaZoom})`
}

function hideMediaViewer() {
    if (!mediaViewerEl) return

    mediaViewerEl.classList.remove('active')
    mediaViewerEl.classList.remove('dragging')
    currentMediaKind = null
    mediaZoom = 1
    mediaPanX = 0
    mediaPanY = 0
    draggingMedia = false

    if (mediaVideoEl) {
        mediaVideoEl.pause()
        mediaVideoEl.removeAttribute('src')
        mediaVideoEl.load()
    }
    if (mediaImageEl) mediaImageEl.removeAttribute('src')
}

async function showMediaTab(tab) {
    if (!mediaViewerEl || !tab || !tab.media || !window.dumbAPI) return

    const mediaUrl = await window.dumbAPI.getMediaUrl(tab.path)
    if (!mediaUrl || activeTab !== tab) return

    currentMediaKind = tab.media
    mediaZoom = 1
    mediaPanX = 0
    mediaPanY = 0
    draggingMedia = false
    mediaViewerEl.classList.remove('dragging')

    if (tab.media === 'image') {
        if (mediaVideoEl) {
            mediaVideoEl.pause()
            mediaVideoEl.removeAttribute('src')
            mediaVideoEl.load()
            mediaVideoEl.style.display = 'none'
        }
        mediaImageEl.src = mediaUrl
        mediaImageEl.style.display = 'block'
    } else {
        if (mediaImageEl) {
            mediaImageEl.removeAttribute('src')
            mediaImageEl.style.display = 'none'
        }
        mediaVideoEl.src = mediaUrl
        mediaVideoEl.style.display = 'block'
        mediaVideoEl.load()
    }

    mediaViewerEl.classList.add('active')
    applyMediaTransform()
}

if (mediaViewerEl) {
    mediaViewerEl.addEventListener('wheel', (e) => {
        if (!mediaViewerEl.classList.contains('active')) return
        e.preventDefault()
        mediaZoom = Math.min(10, Math.max(0.1, mediaZoom * (e.deltaY < 0 ? 1.1 : 0.9)))
        applyMediaTransform()
    }, { passive: false })
}

if (mediaImageEl) {
    mediaImageEl.addEventListener('pointerdown', (e) => {
        if (currentMediaKind !== 'image') return
        draggingMedia = true
        dragStartX = e.clientX
        dragStartY = e.clientY
        dragStartPanX = mediaPanX
        dragStartPanY = mediaPanY
        mediaImageEl.setPointerCapture(e.pointerId)
        mediaViewerEl.classList.add('dragging')
    })

    mediaImageEl.addEventListener('pointermove', (e) => {
        if (!draggingMedia) return
        const zoom = parseFloat(document.body.style.zoom) / 100 || 1
        mediaPanX = dragStartPanX + ((e.clientX - dragStartX) / zoom)
        mediaPanY = dragStartPanY + ((e.clientY - dragStartY) / zoom)
        applyMediaTransform()
    })

    const endMediaDrag = () => {
        draggingMedia = false
        if (mediaViewerEl) mediaViewerEl.classList.remove('dragging')
    }

    mediaImageEl.addEventListener('pointerup', endMediaDrag)
    mediaImageEl.addEventListener('pointercancel', endMediaDrag)
}
