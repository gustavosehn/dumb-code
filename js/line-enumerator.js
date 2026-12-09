const lineNumbers = document.querySelector(".line-numbers")

let activeLineOverlay = null

function getEditorFontSize() {
    return window.editorFontSize || 14
}

function getLineHeight() {
    return getEditorFontSize() * 1.5
}

function updateLineNumbers() {
    const lineCount = view.state.doc.lines
    const currentSpans = lineNumbers.querySelectorAll(".line-number")

    if (currentSpans.length !== lineCount) {
        lineNumbers.innerHTML = ""
        for (let i = 1; i <= lineCount; i++) {
            const span = document.createElement("span")
            span.className = "line-number"
            span.textContent = i
            lineNumbers.appendChild(span)
            lineNumbers.appendChild(document.createTextNode("\n"))
        }
    }

    updateActiveLine()
}

function updateActiveLine() {
    const sel = view.state.selection.main
    const hasSelection = !sel.empty
    const pos = sel.head
    const activeLine = view.state.doc.lineAt(pos).number
    const lh = getLineHeight()

    const spans = lineNumbers.querySelectorAll(".line-number")
    spans.forEach((s, i) => {
        s.classList.toggle("active", !hasSelection && i + 1 === activeLine)
    })

    if (!activeLineOverlay) {
        activeLineOverlay = document.createElement("div")
        activeLineOverlay.className = "active-line-overlay"
        document.body.appendChild(activeLineOverlay)
    }

    if (hasSelection) {
        activeLineOverlay.style.display = "none"
        return
    }

    activeLineOverlay.style.display = ""
    const scroller = document.querySelector(".cm-scroller")
    const scrollTop = scroller ? scroller.scrollTop : 0
    const editorTop = 150

    activeLineOverlay.style.top = (editorTop + 5 + (activeLine - 1) * lh - scrollTop) + "px"
    activeLineOverlay.style.height = lh + "px"
}

function tick() {
    updateLineNumbers()
    requestAnimationFrame(tick)
}

requestAnimationFrame(tick)