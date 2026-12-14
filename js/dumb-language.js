const { ViewPlugin: DumbViewPlugin, Decoration: DumbDecoration } = window.__CM

const dumbKeywords = new Set(['require', 'if', 'else', 'while', 'for', 'fn', 'put', 'move', 'jump', 'halt', 'xor', 'bits', 'org'])
const dumbTypes = new Set(['void', 'char', 'int', 'float', 'double'])
const dumbRegisters = new Set([
    'al', 'ah', 'bl', 'bh', 'cl', 'ch', 'dl', 'dh',
    'sil', 'dil', 'spl', 'bpl',
    'ax', 'bx', 'cx', 'dx', 'si', 'di', 'sp', 'bp',
    'eax', 'ebx', 'ecx', 'edx', 'esi', 'edi', 'esp', 'ebp', 'eip',
    'rax', 'rbx', 'rcx', 'rdx', 'rsi', 'rdi', 'rsp', 'rbp', 'rip',
    'cs', 'ds', 'es', 'fs', 'gs', 'ss'
])

for (let registerIndex = 8; registerIndex <= 15; registerIndex++) {
    dumbRegisters.add('r' + registerIndex)
    dumbRegisters.add('r' + registerIndex + 'b')
    dumbRegisters.add('r' + registerIndex + 'w')
    dumbRegisters.add('r' + registerIndex + 'd')
}

const pythonKeywords = new Set([
    'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue',
    'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in',
    'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield'
])
const pythonConstants = new Set(['True', 'False', 'None'])
const pythonTypes = new Set([
    'int', 'float', 'complex', 'str', 'bool', 'list', 'dict', 'set', 'tuple',
    'bytes', 'bytearray', 'frozenset', 'memoryview', 'object'
])

const cKeywords = new Set([
    'auto', 'break', 'case', 'const', 'continue', 'default', 'do', 'else', 'enum', 'extern', 'for',
    'goto', 'if', 'inline', 'register', 'restrict', 'return', 'sizeof', 'static', 'struct', 'switch',
    'typedef', 'union', 'volatile', 'while'
])
const cTypes = new Set(['void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned', '_Bool'])
const cConstants = new Set(['NULL', 'true', 'false'])

const cppKeywords = new Set([
    ...cKeywords,
    'alignas', 'alignof', 'and', 'and_eq', 'asm', 'bitand', 'bitor', 'catch', 'char8_t', 'char16_t',
    'char32_t', 'class', 'compl', 'concept', 'consteval', 'constexpr', 'constinit', 'const_cast',
    'co_await', 'co_return', 'co_yield', 'decltype', 'delete', 'dynamic_cast', 'explicit', 'export',
    'final', 'friend', 'mutable', 'namespace', 'new', 'noexcept', 'not', 'not_eq', 'nullptr', 'operator',
    'or', 'or_eq', 'override', 'private', 'protected', 'public', 'reinterpret_cast', 'requires',
    'static_assert', 'static_cast', 'template', 'this', 'thread_local', 'throw', 'try', 'typeid',
    'typename', 'using', 'virtual', 'wchar_t', 'xor', 'xor_eq'
])
const cppTypes = new Set([...cTypes, 'bool', 'wchar_t', 'char8_t', 'char16_t', 'char32_t'])
const cppConstants = new Set(['NULL', 'nullptr', 'true', 'false'])

function scanQuoted(line, start, quote) {
    let index = start + 1
    while (index < line.length) {
        if (line[index] === '\\') {
            index += 2
            continue
        }
        if (line[index] === quote) return index + 1
        index += 1
    }
    return line.length
}

function tokenizeDumbLine(line, state) {
    const tokens = []
    let index = 0

    while (index < line.length) {
        const char = line[index]
        const rest = line.substring(index)

        if (state.inBlockComment) {
            const endIndex = line.indexOf('*/', index)
            if (endIndex === -1) {
                tokens.push({ start: index, end: line.length, type: 'comment' })
                return tokens
            }
            tokens.push({ start: index, end: endIndex + 2, type: 'comment' })
            state.inBlockComment = false
            index = endIndex + 2
            continue
        }

        if (rest.startsWith('//')) {
            tokens.push({ start: index, end: line.length, type: 'comment' })
            return tokens
        }

        if (rest.startsWith('/*')) {
            const endIndex = line.indexOf('*/', index + 2)
            if (endIndex === -1) {
                tokens.push({ start: index, end: line.length, type: 'comment' })
                state.inBlockComment = true
                return tokens
            }
            tokens.push({ start: index, end: endIndex + 2, type: 'comment' })
            index = endIndex + 2
            continue
        }

        if (char === '"' || char === "'") {
            const end = scanQuoted(line, index, char)
            tokens.push({ start: index, end, type: 'string' })
            index = end
            continue
        }

        if (char === ':') {
            const moduleMatch = rest.match(/^:[A-Za-z_]\w*:/)
            if (moduleMatch) {
                tokens.push({ start: index, end: index + moduleMatch[0].length, type: 'module' })
                index += moduleMatch[0].length
                continue
            }
        }

        if (rest.startsWith('>>')) {
            tokens.push({ start: index, end: index + 2, type: 'keyword' })
            index += 2
            continue
        }

        const numberMatch = rest.match(/^(?:0[xX][0-9a-fA-F]+|\d[0-9A-Fa-f]*[hH]\b|\d+(?:\.\d+)?)/)
        if (numberMatch) {
            tokens.push({ start: index, end: index + numberMatch[0].length, type: 'number' })
            index += numberMatch[0].length
            continue
        }

        const wordMatch = rest.match(/^[A-Za-z_]\w*/)
        if (wordMatch) {
            const word = wordMatch[0]
            const wordEnd = index + word.length
            if (dumbRegisters.has(word.toLowerCase())) tokens.push({ start: index, end: wordEnd, type: 'register' })
            else if (dumbKeywords.has(word)) tokens.push({ start: index, end: wordEnd, type: 'keyword' })
            else if (dumbTypes.has(word)) tokens.push({ start: index, end: wordEnd, type: 'type' })
            else if (/^[0-9A-Fa-f]+[hH]$/.test(word)) tokens.push({ start: index, end: wordEnd, type: 'number' })
            else if (line[wordEnd] === '(') tokens.push({ start: index, end: wordEnd, type: 'function' })
            else tokens.push({ start: index, end: wordEnd, type: 'variable' })
            index = wordEnd
            continue
        }

        index += 1
    }

    return tokens
}

function tokenizePythonLine(line, state) {
    const tokens = []
    let index = 0

    while (index < line.length) {
        const char = line[index]
        const rest = line.substring(index)

        if (state.inTriple) {
            const endIndex = line.indexOf(state.inTriple, index)
            if (endIndex === -1) {
                tokens.push({ start: index, end: line.length, type: 'string' })
                return tokens
            }
            tokens.push({ start: index, end: endIndex + 3, type: 'string' })
            state.inTriple = null
            index = endIndex + 3
            continue
        }

        if (char === '#') {
            tokens.push({ start: index, end: line.length, type: 'comment' })
            return tokens
        }

        if (char === '@' && line.slice(0, index).trim() === '') {
            const decoratorMatch = rest.match(/^@[\w.]+/)
            if (decoratorMatch) {
                tokens.push({ start: index, end: index + decoratorMatch[0].length, type: 'decorator' })
                index += decoratorMatch[0].length
                continue
            }
        }

        const prefixMatch = rest.match(/^(?:[rRbBuUfF]{1,2})(?=["'])/)
        const stringStart = index + (prefixMatch ? prefixMatch[0].length : 0)
        const quoteChar = line[stringStart]

        if (quoteChar === '"' || quoteChar === "'") {
            const triple = quoteChar.repeat(3)
            if (line.startsWith(triple, stringStart)) {
                const endIndex = line.indexOf(triple, stringStart + 3)
                if (endIndex === -1) {
                    tokens.push({ start: index, end: line.length, type: 'string' })
                    state.inTriple = triple
                    return tokens
                }
                tokens.push({ start: index, end: endIndex + 3, type: 'string' })
                index = endIndex + 3
                continue
            }

            const end = scanQuoted(line, stringStart, quoteChar)
            tokens.push({ start: index, end, type: 'string' })
            index = end
            continue
        }

        const numberMatch = rest.match(/^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?j?)/)
        if (numberMatch) {
            tokens.push({ start: index, end: index + numberMatch[0].length, type: 'number' })
            index += numberMatch[0].length
            continue
        }

        const wordMatch = rest.match(/^[A-Za-z_]\w*/)
        if (wordMatch) {
            const word = wordMatch[0]
            const wordEnd = index + word.length
            if (pythonKeywords.has(word)) tokens.push({ start: index, end: wordEnd, type: 'keyword' })
            else if (pythonConstants.has(word)) tokens.push({ start: index, end: wordEnd, type: 'constant' })
            else if (pythonTypes.has(word)) tokens.push({ start: index, end: wordEnd, type: 'type' })
            else if (/^\s*\(/.test(line.slice(wordEnd))) tokens.push({ start: index, end: wordEnd, type: 'function' })
            else tokens.push({ start: index, end: wordEnd, type: 'variable' })
            index = wordEnd
            continue
        }

        index += 1
    }

    return tokens
}

function createCStyleTokenizer(config) {
    const keywords = new Set(config.keywords)
    const types = new Set(config.types)
    const constants = new Set(config.constants)

    return function tokenizeCLine(line, state) {
        const tokens = []
        let index = 0

        while (index < line.length) {
            const char = line[index]
            const rest = line.substring(index)

            if (state.inBlockComment) {
                const endIndex = line.indexOf('*/', index)
                if (endIndex === -1) {
                    tokens.push({ start: index, end: line.length, type: 'comment' })
                    return tokens
                }
                tokens.push({ start: index, end: endIndex + 2, type: 'comment' })
                state.inBlockComment = false
                index = endIndex + 2
                continue
            }

            if (char === '#' && line.slice(0, index).trim() === '') {
                const directiveMatch = rest.match(/^#\s*[A-Za-z_]\w*/)
                if (directiveMatch) {
                    tokens.push({ start: index, end: index + directiveMatch[0].length, type: 'preprocessor' })
                    index += directiveMatch[0].length

                    const directiveName = directiveMatch[0].replace(/^#\s*/, '')
                    if (directiveName === 'include') {
                        const spaces = line.slice(index).match(/^\s*/)[0].length
                        const argumentStart = index + spaces
                        if (line[argumentStart] === '<') {
                            const closeIndex = line.indexOf('>', argumentStart + 1)
                            if (closeIndex !== -1) {
                                tokens.push({ start: argumentStart, end: closeIndex + 1, type: 'string' })
                                index = closeIndex + 1
                            }
                        }
                    }
                    continue
                }
            }

            if (rest.startsWith('//')) {
                tokens.push({ start: index, end: line.length, type: 'comment' })
                return tokens
            }

            if (rest.startsWith('/*')) {
                const endIndex = line.indexOf('*/', index + 2)
                if (endIndex === -1) {
                    tokens.push({ start: index, end: line.length, type: 'comment' })
                    state.inBlockComment = true
                    return tokens
                }
                tokens.push({ start: index, end: endIndex + 2, type: 'comment' })
                index = endIndex + 2
                continue
            }

            if (char === '"' || char === "'") {
                const end = scanQuoted(line, index, char)
                tokens.push({ start: index, end, type: 'string' })
                index = end
                continue
            }

            const numberMatch = rest.match(/^(?:0[xX][0-9a-fA-F']+|0[bB][01']+|\d[\d']*(?:\.\d[\d']*)?(?:[eE][+-]?\d+)?)(?:[uUlLfF]+)?/)
            if (numberMatch) {
                tokens.push({ start: index, end: index + numberMatch[0].length, type: 'number' })
                index += numberMatch[0].length
                continue
            }

            const wordMatch = rest.match(/^[A-Za-z_]\w*/)
            if (wordMatch) {
                const word = wordMatch[0]
                const wordEnd = index + word.length
                if (keywords.has(word)) tokens.push({ start: index, end: wordEnd, type: 'keyword' })
                else if (types.has(word) || /_t$/.test(word)) tokens.push({ start: index, end: wordEnd, type: 'type' })
                else if (constants.has(word) || /^[A-Z_][A-Z0-9_]*$/.test(word)) tokens.push({ start: index, end: wordEnd, type: 'constant' })
                else if (/^\s*\(/.test(line.slice(wordEnd))) tokens.push({ start: index, end: wordEnd, type: 'function' })
                else tokens.push({ start: index, end: wordEnd, type: 'variable' })
                index = wordEnd
                continue
            }

            index += 1
        }

        return tokens
    }
}

const tokenizeCLine = createCStyleTokenizer({
    keywords: cKeywords,
    types: cTypes,
    constants: cConstants
})

const tokenizeCppLine = createCStyleTokenizer({
    keywords: cppKeywords,
    types: cppTypes,
    constants: cppConstants
})

function syntaxLanguageForPath(filePath) {
    if (!filePath) return null
    const value = String(filePath)
    if (value.startsWith('untitled:')) return null

    const lower = value.toLowerCase()
    if (lower.endsWith('.dumb')) return 'dumb'
    if (lower.endsWith('.py') || lower.endsWith('.pyw')) return 'python'
    if (
        lower.endsWith('.cpp') || lower.endsWith('.cc') || lower.endsWith('.cxx') ||
        lower.endsWith('.c++') || lower.endsWith('.hpp') || lower.endsWith('.hh') ||
        lower.endsWith('.hxx') || lower.endsWith('.h++') || lower.endsWith('.ipp')
    ) return 'cpp'
    if (lower.endsWith('.c') || lower.endsWith('.h')) return 'c'
    return null
}

function createSyntaxState(languageId) {
    return languageId === 'python' ? { inTriple: null } : { inBlockComment: false }
}

function tokenizeSyntaxLine(languageId, line, state) {
    if (languageId === 'dumb') return tokenizeDumbLine(line, state)
    if (languageId === 'python') return tokenizePythonLine(line, state)
    if (languageId === 'cpp') return tokenizeCppLine(line, state)
    return tokenizeCLine(line, state)
}

let lastBreadcrumbTabRef
let lastBreadcrumbCaret = -1
let lastBreadcrumbDoc = null
let lastBreadcrumbHtml = null

function escapeDumbHtml(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function renderDumbHeaderHtml(header) {
    const tokens = tokenizeDumbLine(header, { inBlockComment: false })
    let html = ''
    let cursor = 0

    for (const token of tokens) {
        if (token.start > cursor) html += escapeDumbHtml(header.slice(cursor, token.start))
        html += `<span class="dumb-token dumb-${token.type}">${escapeDumbHtml(header.slice(token.start, token.end))}</span>`
        cursor = token.end
    }

    if (cursor < header.length) html += escapeDumbHtml(header.slice(cursor))
    return html
}

function findDumbFunctionAtCaret(doc, pos) {
    const stack = []
    let pendingFnHeader = null
    const caretLine = doc.lineAt(pos)

    for (let lineNumber = 1; lineNumber <= caretLine.number; lineNumber++) {
        const line = doc.line(lineNumber)
        const limit = lineNumber === caretLine.number ? pos - line.from : line.text.length
        const text = line.text.slice(0, limit)

        const fnMatch = text.match(/^\s*fn\b[^{]*/)
        if (fnMatch) pendingFnHeader = fnMatch[0].trim()

        for (const char of text) {
            if (char === ';') {
                pendingFnHeader = null
            } else if (char === '{') {
                stack.push(pendingFnHeader ? { kind: 'fn', header: pendingFnHeader } : { kind: 'block' })
                pendingFnHeader = null
            } else if (char === '}') {
                stack.pop()
            }
        }
    }

    for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].kind === 'fn') return stack[i].header
    }

    return null
}

function invalidateDumbBreadcrumb() {
    lastBreadcrumbTabRef = undefined
}

function updateDumbBreadcrumb() {
    if (typeof view === 'undefined' || typeof activeTab === 'undefined') return

    const tab = activeTab
    const activePath = tab && tab.path ? String(tab.path) : ''

    const caret = view.state.selection.main.head
    const doc = view.state.doc

    if (tab === lastBreadcrumbTabRef && caret === lastBreadcrumbCaret && doc === lastBreadcrumbDoc) return

    lastBreadcrumbTabRef = tab
    lastBreadcrumbCaret = caret
    lastBreadcrumbDoc = doc

    if (!activePath.toLowerCase().endsWith('.dumb')) {
        if (lastBreadcrumbHtml !== null && tab && !tab.welcome) filenameLabel.textContent = tab.name
        lastBreadcrumbHtml = null
        return
    }

    const header = findDumbFunctionAtCaret(doc, caret)
    const html = header
        ? escapeDumbHtml(tab.name) + ' -> ' + renderDumbHeaderHtml(header)
        : escapeDumbHtml(tab.name)

    if (html === lastBreadcrumbHtml) return
    lastBreadcrumbHtml = html
    filenameLabel.innerHTML = html
}

const dumbLanguagePlugin = DumbViewPlugin.fromClass(class {
    constructor(view) {
        this.languageId = syntaxLanguageForPath(
            typeof activeTab !== 'undefined' && activeTab && activeTab.path ? activeTab.path : null
        )
        this.decorations = this.buildDecorations(view)
    }

    update(update) {
        const languageId = syntaxLanguageForPath(
            typeof activeTab !== 'undefined' && activeTab && activeTab.path ? activeTab.path : null
        )

        if (update.docChanged || update.viewportChanged || languageId !== this.languageId) {
            this.languageId = languageId
            this.decorations = this.buildDecorations(update.view)
        }
    }

    buildDecorations(view) {
        const languageId = this.languageId
        if (!languageId) return DumbDecoration.none

        const decorations = []
        const doc = view.state.doc
        const visibleRanges = view.visibleRanges
        const state = createSyntaxState(languageId)

        for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber++) {
            const line = doc.line(lineNumber)
            const tokens = tokenizeSyntaxLine(languageId, line.text, state)

            const isVisible = visibleRanges.some(range => line.to >= range.from && line.from <= range.to)
            if (!isVisible) continue

            for (const token of tokens) {
                if (token.start >= token.end) continue
                decorations.push(
                    DumbDecoration.mark({ class: 'dumb-token dumb-' + token.type })
                        .range(line.from + token.start, line.from + token.end)
                )
            }
        }

        return DumbDecoration.set(decorations, true)
    }
}, {
    decorations: plugin => plugin.decorations
})
