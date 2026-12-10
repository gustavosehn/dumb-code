const topbarEl = document.getElementById('topbar')

topbarEl.addEventListener('mousedown', (e) => {
    if (e.target.closest('.winbtn') || e.target.closest('.topbar-menu-btn') || e.target.closest('#menu-toggle')) return

})

function compensateZoom() {
    const scale = 1 / (window.outerWidth / window.innerWidth)
    topbarEl.style.transform = `scale(${scale})`
    topbarEl.style.transformOrigin = 'top left'
    topbarEl.style.width = `${100 / scale}%`
}

compensateZoom()
window.addEventListener('resize', compensateZoom)

const menuItems = document.querySelectorAll('.topbar-menu-item')
let activeMenu = null
let activeDropdown = null
let activeDropdownOrigin = null

function positionDropdown(item) {
    const btn = item.querySelector('.topbar-menu-btn')
    const rect = btn.getBoundingClientRect()
    const bodyZoom = parseFloat(document.body.style.zoom) / 100 || 1

    activeDropdown.style.top = ((rect.bottom / bodyZoom) + 10) + 'px'
    activeDropdown.style.left = (rect.left / bodyZoom) + 'px'
    activeDropdown.style.transformOrigin = 'top left'
}

function openMenu(item) {
    if (activeMenu && activeMenu !== item) {
        closeMenu(activeMenu)
    }

    const dropdown = item.querySelector('.topbar-dropdown')
    document.body.appendChild(dropdown)
    activeDropdown = dropdown
    activeDropdownOrigin = item

    dropdown.style.transform = 'scale(1)'
    dropdown.style.transformOrigin = 'top left'

    positionDropdown(item)
    dropdown.style.display = 'block'
    item.querySelector('.topbar-menu-btn').classList.add('active')
    activeMenu = item
}

function closeMenu(item) {
    const themeSubmenu = document.getElementById('theme-submenu')
    if (themeSubmenu) themeSubmenu.classList.remove('open')

    if (activeDropdown && activeDropdownOrigin === item) {
        activeDropdownOrigin.appendChild(activeDropdown)
        activeDropdown.style.display = 'none'
        activeDropdown = null
        activeDropdownOrigin = null
    }
    item.querySelector('.topbar-menu-btn').classList.remove('active')
    if (activeMenu === item) activeMenu = null
}

function closeAll() {
    menuItems.forEach(item => closeMenu(item))
}

menuItems.forEach(item => {
    const btn = item.querySelector('.topbar-menu-btn')

    btn.addEventListener('mouseenter', () => {
        openMenu(item)
    })

    btn.addEventListener('click', (e) => {
        e.stopPropagation()
        if (activeMenu === item) {
            closeMenu(item)
        } else {
            openMenu(item)
        }
    })

    item.querySelectorAll('.topbar-dropdown button').forEach(dropBtn => {
        dropBtn.addEventListener('click', () => {
            const label = dropBtn.querySelector('.dd-label')?.textContent.trim() || dropBtn.textContent.trim()
            const currentZoom = parseFloat(document.body.style.zoom) || 150

            if (label === 'Zoom In') {
                document.body.style.zoom = (currentZoom + 10) + '%'
            } else if (label === 'Zoom Out') {
                document.body.style.zoom = Math.max(currentZoom - 10, 10) + '%'
            } else if (label === 'Reset Zoom') {
                document.body.style.zoom = '150%'
            } else if (label === 'Spawn Task') {
                if (window.dumbAPI) window.dumbAPI.spawnTask()
            } else if (label === 'New') {
                createUntitledTab()
            } else if (label === 'Open File') {
                openFileFromDialog()
            } else if (label === 'Open Folder') {
                openFolderFromDialog()
            } else if (label === 'Save') {
                saveProjectFiles()
            } else if (label === 'Save as...') {
                saveAsProject()
            } else if (label === 'Close Project') {
                closeProject()
            } else if (label === 'Project Panel') {
                toggleProjectPanel()
            } else if (label === 'Terminal Panel') {
                toggleTerminalPanel()
            } else if (label === 'Cut') {
                if (typeof cutEditorSelection === 'function') cutEditorSelection()
            } else if (label === 'Copy') {
                if (typeof copyEditorSelection === 'function') copyEditorSelection(false)
            } else if (label === 'Copy and Trim') {
                if (typeof copyEditorSelection === 'function') copyEditorSelection(true)
            } else if (label === 'Paste') {
                if (typeof pasteEditorSelection === 'function') pasteEditorSelection()
            } else if (label === 'Select Theme...') {
                const themeSubmenu = document.getElementById('theme-submenu')
                if (themeSubmenu) themeSubmenu.classList.toggle('open')
                return
            } else if (dropBtn.dataset.themeOption) {
                if (window.dumbAPI) window.dumbAPI.applyTheme(dropBtn.dataset.themeOption)
            }

            closeAll()
        })
    })
})

document.addEventListener('click', (e) => {
    if (!topbarEl.contains(e.target) && !activeDropdown?.contains(e.target)) {
        closeAll()
    }
})

document.addEventListener('mousemove', (e) => {
    if (!activeMenu) return
    if (topbarEl.contains(e.target)) return
    if (activeDropdown?.contains(e.target)) return
    closeAll()
})