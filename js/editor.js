const { EditorView, basicSetup, EditorState, ViewPlugin, Prec, keymap } = window.__CM

let typingTimeout = null
window.editorFontSize = 14
let editorFontSize = 14

const fakeCursor = document.createElement("div")
fakeCursor.className = "fake-cursor"

function getLineHeight() {
    return editorFontSize * 1.5
}

function getZoom() {
    return parseFloat(document.body.style.zoom) / 100 || 1
}

function updateCursor() {
    const pos = view.state.selection.main.head
    const coords = view.coordsAtPos(pos)
    if (coords) {
        const rect = view.dom.getBoundingClientRect()
        const zoom = getZoom()
        fakeCursor.style.left = ((coords.left - rect.left) / zoom) + "px"
        fakeCursor.style.top = ((coords.top - rect.top) / zoom) + "px"
    }
    fakeCursor.style.height = getLineHeight() + "px"
    if (typeof updateDumbBreadcrumb === "function") updateDumbBreadcrumb()
    requestAnimationFrame(updateCursor)
}

let activeFilePath = null

const typingListener = EditorView.updateListener.of((update) => {
    if (update.docChanged) {
        fakeCursor.classList.add("typing")
        clearTimeout(typingTimeout)
        typingTimeout = setTimeout(() => {
            fakeCursor.classList.remove("typing")
        }, 500)

        if (activeFilePath !== null && typeof fileStore !== "undefined") {
            const content = update.state.doc.toString()
            fileStore[activeFilePath] = content

            if (typeof activeTab !== "undefined" && activeTab && activeTab.path === activeFilePath && typeof savedContents !== "undefined") {
                const unsaved = savedContents[activeFilePath] !== content
                if (activeTab.unsaved !== unsaved) {
                    activeTab.unsaved = unsaved
                    if (typeof renderTabs === "function") renderTabs()
                }
            }
        }
    }
})

function tightRectsForRange(view, from, to) {
    if (from >= to) return []
    const zoom = getZoom()
    const doc = view.state.doc
    const scrollRect = view.scrollDOM.getBoundingClientRect()
    const baseLeft = scrollRect.left / zoom - view.scrollDOM.scrollLeft
    const baseTop = scrollRect.top / zoom - view.scrollDOM.scrollTop
    const rects = []
    let pos = from
    while (pos < to) {
        const lineObj = doc.lineAt(pos)
        const lineStart = Math.max(lineObj.from, pos)
        const lineEnd = Math.min(lineObj.to, to)
        const lineH = Math.ceil(view.defaultLineHeight / zoom)
        if (lineStart < lineEnd) {
            const startCoords = view.coordsAtPos(lineStart, 1)
            const endCoords = view.coordsAtPos(lineEnd, -1)
            if (startCoords && endCoords) {
                const left = startCoords.left / zoom - baseLeft
                const top = Math.round(startCoords.top / zoom - baseTop)
                const width = endCoords.right / zoom - startCoords.left / zoom
                if (width > 0) rects.push({ left, top, width, height: lineH })
            }
        } else {
            const coords = view.coordsAtPos(lineObj.from, 1)
            if (coords) {
                const left = coords.left / zoom - baseLeft
                const top = Math.round(coords.top / zoom - baseTop)
                rects.push({ left, top, width: 2, height: lineH })
            }
        }
        pos = lineObj.to + 1
    }
    return rects
}

class TightSelectionView {
    constructor(view) {
        this.view = view
        this.pending = false
        this.dom = document.createElement("div")
        this.dom.style.cssText = "position:absolute;top:0;left:0;pointer-events:none;z-index:-1;"
        view.scrollDOM.appendChild(this.dom)
        this.scheduleRender()
    }

    scheduleRender() {
        if (this.pending) return
        this.pending = true
        requestAnimationFrame(() => {
            this.pending = false
            this.render()
        })
    }

    render() {
        this.dom.innerHTML = ""
        const selectionBackground = document.body.classList.contains('light-mode') ? 'rgba(26,125,232,0.28)' : document.body.classList.contains('dark-blue-mode') ? '#2f4d75' : '#2244aa'
        for (const range of this.view.state.selection.ranges) {
            if (range.empty) continue
            const rects = tightRectsForRange(this.view, range.from, range.to)
            for (let i = 0; i < rects.length; i++) {
                const r = rects[i]
                const prev = rects[i - 1]
                const next = rects[i + 1]
                const R = 4
                const rRight = r.left + r.width
                const rBottom = r.top + r.height
                const covers = (other, x, y) =>
                    other && x >= other.left && x <= other.left + other.width &&
                    y >= other.top && y <= other.top + other.height
                const topLeft     = covers(prev, r.left,  r.top)    ? 0 : R
                const topRight    = covers(prev, rRight,  r.top)    ? 0 : R
                const bottomRight = covers(next, rRight,  rBottom)  ? 0 : R
                const bottomLeft  = covers(next, r.left,  rBottom)  ? 0 : R
                const el = document.createElement("div")
                el.style.cssText = `position:absolute;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;background:${selectionBackground};border-radius:${topLeft}px ${topRight}px ${bottomRight}px ${bottomLeft}px;`
                this.dom.appendChild(el)
            }
        }
    }

    update(update) {
        if (update.docChanged || update.selectionSet || update.viewportChanged || update.geometryChanged) {
            this.scheduleRender()
            const hasSelection = update.state.selection.ranges.some(r => !r.empty)
            update.view.dom.classList.toggle("has-selection", hasSelection)
        }
    }

    destroy() {
        this.dom.remove()
    }
}

const tightSelectionPlugin = ViewPlugin.define((view) => new TightSelectionView(view))

const hideNative = Prec.highest(EditorView.theme({
    ".cm-content": {
        "& ::selection": { backgroundColor: "transparent !important" },
        "&::selection": { backgroundColor: "transparent !important" },
    },
    ".cm-line": {
        "& ::selection": { backgroundColor: "transparent !important" },
        "&::selection": { backgroundColor: "transparent !important" },
    },
}))

const autoIndent = Prec.highest(keymap.of([{
    key: "Enter",
    run(view) {
        if (typeof activeTab !== "undefined" && activeTab && activeTab.media) return true

        const state = view.state
        const sel = state.selection.main
        const pos = sel.head
        const line = state.doc.lineAt(pos)
        const textBeforeCursor = state.doc.sliceString(line.from, pos)

        const indentMatch = textBeforeCursor.match(/^(\s*)/)
        const indent = indentMatch ? indentMatch[1] : ""
        const increasedIndent = textBeforeCursor.trimEnd().endsWith("{") ? indent + "\t" : indent

        let dedent = indent
        if (increasedIndent.endsWith("\t")) dedent = increasedIndent.slice(0, -1)
        else if (increasedIndent.endsWith("    ")) dedent = increasedIndent.slice(0, -4)

        const afterCursor = state.doc.sliceString(pos)

        if (sel.empty && afterCursor.trim().startsWith("}")) {
            const leadingWhitespace = afterCursor.match(/^\s*/)[0]
            const insert = "\n" + increasedIndent + "\n" + dedent
            view.dispatch({
                changes: { from: sel.from, to: pos + leadingWhitespace.length, insert },
                selection: { anchor: sel.from + 1 + increasedIndent.length }
            })
        } else {
            const insert = "\n" + increasedIndent
            view.dispatch({
                changes: { from: sel.from, to: sel.to, insert },
                selection: { anchor: sel.from + insert.length }
            })
        }

        return true
    }
}]))

const tabKey = EditorView.domEventHandlers({
    keydown(e, view) {
        if (e.key !== "Tab" || e.shiftKey) return false
        if (typeof activeTab !== "undefined" && activeTab && activeTab.media) {
            e.preventDefault()
            return true
        }

        e.preventDefault()
        const range = view.state.selection.main
        view.dispatch({
            changes: { from: range.from, to: range.to, insert: "\t" },
            selection: { anchor: range.from + 1 }
        })
        return true
    }
})

const view = new EditorView({
    state: EditorState.create({
        doc: "",
        extensions: [basicSetup, typingListener, tightSelectionPlugin, hideNative, autoIndent, tabKey, dumbLanguagePlugin]
    }),
    parent: document.getElementById("codeEditor")
})

view.dom.appendChild(fakeCursor)
requestAnimationFrame(updateCursor)

function applyEditorFontSize(size) {
    editorFontSize = Math.min(40, Math.max(6, size))
    window.editorFontSize = editorFontSize
    const lh = getLineHeight()
    view.dom.style.fontSize = editorFontSize + "px"
    view.dom.style.lineHeight = lh + "px"
    document.querySelectorAll(".cm-line, .cm-content").forEach(el => {
        el.style.lineHeight = lh + "px"
    })
    const lineNumbersEl = document.querySelector(".line-numbers")
    if (lineNumbersEl) {
        lineNumbersEl.style.fontSize = editorFontSize + "px"
        lineNumbersEl.style.lineHeight = lh + "px"
    }
    document.querySelectorAll(".line-number").forEach(el => {
        el.style.lineHeight = lh + "px"
    })
    if (document.querySelector(".active-line-overlay")) {
        document.querySelector(".active-line-overlay").style.height = lh + "px"
    }
}

window.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) return
    e.preventDefault()
    applyEditorFontSize(editorFontSize + (e.deltaY < 0 ? 1 : -1))
}, { passive: false })

window.addEventListener("keydown", (e) => {
    if (!e.ctrlKey) return
    if (!e.shiftKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault()
        if (typeof saveActiveFile === "function") saveActiveFile()
    } else if (e.key === "=" || e.key === "+") {
        e.preventDefault()
        applyEditorFontSize(editorFontSize + 1)
    } else if (e.key === "-") {
        e.preventDefault()
        applyEditorFontSize(editorFontSize - 1)
    } else if (e.key === "0") {
        e.preventDefault()
        applyEditorFontSize(14)
    }
})

function hasActiveFileTab() {
    return typeof activeTab !== "undefined" && activeTab && !activeTab.welcome && !activeTab.media && typeof view !== "undefined"
}

function getEditorSelectionText() {
    const range = view.state.selection.main
    return view.state.doc.sliceString(range.from, range.to)
}

async function writeClipboardText(text) {
    if (window.dumbAPI && window.dumbAPI.copyText) {
        await window.dumbAPI.copyText(text)
    } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text).catch(() => {})
    }
}

async function readClipboardText() {
    if (window.dumbAPI && window.dumbAPI.readClipboardText) {
        return await window.dumbAPI.readClipboardText()
    }
    if (navigator.clipboard) {
        return await navigator.clipboard.readText().catch(() => "")
    }
    return ""
}

function copyEditorSelection(trimSelection) {
    if (!hasActiveFileTab()) return

    const text = getEditorSelectionText()
    const copiedText = trimSelection ? text.trim() : text
    if (!copiedText) return

    writeClipboardText(copiedText)
}

function cutEditorSelection() {
    if (!hasActiveFileTab()) return

    const range = view.state.selection.main
    const text = view.state.doc.sliceString(range.from, range.to)
    if (!text) return

    writeClipboardText(text)
    view.dispatch({
        changes: { from: range.from, to: range.to, insert: "" },
        selection: { anchor: range.from }
    })
}

async function pasteEditorSelection() {
    if (!hasActiveFileTab()) return

    const text = await readClipboardText()
    if (!text) return

    const range = view.state.selection.main
    view.dispatch({
        changes: { from: range.from, to: range.to, insert: text },
        selection: { anchor: range.from + text.length }
    })
}