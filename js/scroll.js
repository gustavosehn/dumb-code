const thumb = document.querySelector(".scrollbar-thumb")
const track = document.querySelector(".scrollbar-track")

function getScroller() {
    return document.querySelector(".cm-scroller")
}

function updateThumb() {
    const editor = getScroller()
    if (!editor) return
    if (editor.scrollHeight <= editor.clientHeight) {
        track.style.display = "none"
        return
    }
    track.style.display = "block"
    const visible = editor.clientHeight / editor.scrollHeight
    const thumbHeight = Math.max(8, track.clientHeight * visible)
    const position = (editor.scrollTop / editor.scrollHeight) * track.clientHeight
    thumb.style.height = thumbHeight + "px"
    thumb.style.top = position + "px"
}

function attachScrollEvents() {
    const editor = getScroller()
    if (!editor) {
        requestAnimationFrame(attachScrollEvents)
        return
    }
    editor.addEventListener("scroll", updateThumb)
    editor.addEventListener("wheel", (e) => {
        e.preventDefault()
        editor.scrollTop += e.deltaY > 0 ? 40 : -40
    }, { passive: false })
    editor.addEventListener("click", () => {
        track.style.display = "none"
    })
    updateThumb()
}

attachScrollEvents()
