const tabbarEl = document.getElementById("tabbar")
const filenameLabel = document.getElementById("filename-label")
const cover = document.getElementById("tab-border-cover")
const codeEditor = document.getElementById("codeEditor")
const welcomePage = document.getElementById("welcomePage")
const filenameBar = document.getElementById("filename")

const openTabs = []
let activeTab = null

function openFile(name, path) {
    path = path || name
    const existing = openTabs.find(t => t.path === path)
    if (existing) {
        setActiveTab(existing)
        return
    }

    const tab = { name, path, unsaved: false }
    openTabs.push(tab)
    renderTabs()
    setActiveTab(tab)
}

function closeTabByPath(path) {
    const tab = openTabs.find(t => t.path === path)
    if (tab) closeTab(tab)
}

function renameTabIfOpen(oldPath, newName, newPath) {
    const tab = openTabs.find(t => t.path === oldPath)
    if (!tab) return
    tab.name = newName
    tab.path = newPath
    if (activeTab === tab && typeof activeFilePath !== "undefined") {
        activeFilePath = newPath
    }
    renderTabs()
}

function closeTab(tab) {
    const idx = openTabs.indexOf(tab)
    openTabs.splice(idx, 1)

    if (activeTab === tab) {
        const next = openTabs[idx] || openTabs[idx - 1] || null
        if (!next) {
            if (!openTabs.find(t => t.welcome)) {
                openTabs.unshift(welcomeTab)
            }
            setActiveTab(welcomeTab)
        } else {
            setActiveTab(next)
        }
    } else {
        renderTabs()
    }
}

function setActiveTab(tab) {
    activeTab = tab
    filenameLabel.textContent = tab && !tab.welcome ? tab.name : ""

    if (!tab) {
        codeEditor.style.display = "none"
        filenameBar.style.display = "none"
        welcomePage.classList.remove("active")
    } else if (tab.welcome) {
        codeEditor.style.display = "none"
        filenameBar.style.display = "none"
        welcomePage.style.top = "73px"
        welcomePage.style.height = "calc(100vh - 86px)"
        welcomePage.classList.add("active")
    } else {
        codeEditor.style.display = "block"
        filenameBar.style.display = "block"
        welcomePage.style.top = "137px"
        welcomePage.style.height = "calc(100vh - 150px)"
        welcomePage.classList.remove("active")

        if (typeof view !== "undefined" && typeof fileStore !== "undefined" && tab.path) {
            activeFilePath = tab.path
            const content = fileStore[tab.path] || ""
            view.dispatch({
                changes: { from: 0, to: view.state.doc.length, insert: content }
            })
        }
    }

    renderTabs()
}

function renderTabs() {
    tabbarEl.innerHTML = ""
    openTabs.forEach(tab => {
        const el = document.createElement("div")
        el.className = "tab" + (tab === activeTab ? " active" : "")

        const name = document.createElement("span")
        name.className = "tab-name"
        name.textContent = tab.name

        const closeBtn = document.createElement("button")
        closeBtn.className = "tab-close"
        closeBtn.textContent = "×"
        if (tab.welcome && openTabs.length === 1) {
            closeBtn.style.display = "none"
        }
        closeBtn.addEventListener("click", (e) => {
            e.stopPropagation()
            closeTab(tab)
        })

        if (tab.unsaved) {
            const dot = document.createElement("div")
            dot.className = "tab-dot"
            el.appendChild(dot)
        }

        el.appendChild(name)
        el.appendChild(closeBtn)

        el.addEventListener("click", () => setActiveTab(tab))

        tabbarEl.appendChild(el)
    })

    if (activeTab) {
        const activeEl = tabbarEl.querySelector(".tab.active")
        const rect = activeEl.getBoundingClientRect()
        const wrapperRect = tabbarEl.parentElement.getBoundingClientRect()
        const zoom = parseFloat(document.body.style.zoom) / 100 || 1
        cover.style.display = "block"
        cover.style.left = ((rect.left - wrapperRect.left) / zoom) + "px"
        cover.style.width = (rect.width / zoom) + "px"
    } else {
        cover.style.display = "none"
    }
}

const welcomeTab = { name: "Welcome", welcome: true, unsaved: false }
openTabs.push(welcomeTab)
renderTabs()
setActiveTab(welcomeTab)
