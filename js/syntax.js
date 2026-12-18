const { EditorView: SyntaxEditorView, ViewPlugin: SyntaxViewPlugin, Decoration: SyntaxDecoration, Prec: SyntaxPrec, keymap: SyntaxKeymap, hoverTooltip: SyntaxHoverTooltip } = window.__CM

const syntaxLanguages = []

function registerSyntaxLanguage(definition) {
    syntaxLanguages.push(definition)
    window.dispatchEvent(new CustomEvent('dumb-language-registered', { detail: { language: definition } }))
}

function syntaxLanguageForPath(filePath) {
    if (!filePath) return null
    const value = String(filePath)
    if (value.startsWith('untitled:')) return null

    const normalized = value.replace(/\\/g, '/')
    const baseName = normalized.slice(normalized.lastIndexOf('/') + 1)
    const filenameMatch = syntaxLanguages.find(language => language.filename && language.filename.toLowerCase() === baseName.toLowerCase())
    if (filenameMatch) return filenameMatch

    const dotIndex = baseName.lastIndexOf('.')
    if (dotIndex === -1) return null

    const extension = baseName.slice(dotIndex + 1).toLowerCase()
    return syntaxLanguages.find(language => language.extensions.includes(extension)) || null
}

function activeSyntaxLanguage() {
    if (typeof activeTab === 'undefined' || !activeTab || !activeTab.path) return null
    return syntaxLanguageForPath(activeTab.path)
}

function scanQuotedString(line, start, quote) {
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

function maskSyntaxLine(line, tokens) {
    let masked = ''
    let cursor = 0

    for (const token of tokens) {
        if (token.type !== 'string' && token.type !== 'comment') continue
        if (token.start > cursor) masked += line.slice(cursor, token.start)
        masked += ' '.repeat(Math.max(0, token.end - token.start))
        cursor = token.end
    }

    if (cursor < line.length) masked += line.slice(cursor)
    return masked
}

function syntaxTokenizedLines(language, doc) {
    const state = language.createState()
    const lines = []

    for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber++) {
        const line = doc.line(lineNumber)
        const tokens = language.tokenize(line.text, state)
        lines.push({
            number: lineNumber,
            from: line.from,
            to: line.to,
            text: line.text,
            tokens,
            masked: maskSyntaxLine(line.text, tokens)
        })
    }

    return lines
}

function syntaxTokenizedTextLines(language, text) {
    const state = language.createState()
    return String(text).split('\n').map((lineText, index) => {
        const tokens = language.tokenize(lineText, state)
        return {
            number: index + 1,
            from: 0,
            to: lineText.length,
            text: lineText,
            tokens,
            masked: maskSyntaxLine(lineText, tokens)
        }
    })
}

function syntaxEditDistance(left, right) {
    let previous = []
    for (let column = 0; column <= right.length; column++) previous[column] = column

    for (let row = 1; row <= left.length; row++) {
        const current = [row]
        for (let column = 1; column <= right.length; column++) {
            const cost = left[row - 1] === right[column - 1] ? 0 : 1
            current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + cost)
        }
        previous = current
    }

    return previous[right.length]
}

function syntaxClosestMatch(word, candidates) {
    const normalizedWord = String(word).toLowerCase()
    let best = null
    let bestDistance = Infinity

    for (const candidate of candidates || []) {
        const distance = syntaxEditDistance(normalizedWord, String(candidate).toLowerCase())
        if (distance < bestDistance) {
            bestDistance = distance
            best = candidate
        }
    }

    const threshold = normalizedWord.length <= 4 ? 1 : 2
    return bestDistance <= threshold ? best : null
}

function syntaxWordAt(doc, pos) {
    const line = doc.lineAt(pos)
    const column = pos - line.from
    const before = line.text.slice(0, column)
    const match = before.match(/[A-Za-z_][\w]*$/)
    if (!match) return null

    const word = match[0]
    const from = pos - word.length
    const suffixMatch = line.text.slice(column).match(/^\w*/)
    const to = pos + (suffixMatch ? suffixMatch[0].length : 0)

    return { word, from, to }
}

function checkSyntaxBrackets(lines) {
    const openerFor = { ')': '(', ']': '[', '}': '{' }
    const openers = { '(': true, '[': true, '{': true }
    const stack = []
    const errors = []

    for (const lineInfo of lines) {
        for (let index = 0; index < lineInfo.masked.length; index++) {
            const char = lineInfo.masked[index]
            const pos = lineInfo.from + index

            if (openers[char]) {
                stack.push({ char, pos })
            } else if (openerFor[char]) {
                const top = stack[stack.length - 1]
                if (top && top.char === openerFor[char]) {
                    stack.pop()
                } else {
                    errors.push({ from: pos, to: pos + 1, message: "Unmatched '" + char + "'" })
                }
            }
        }
    }

    for (const item of stack) {
        errors.push({ from: item.pos, to: item.pos + 1, message: "Unclosed '" + item.char + "'" })
    }

    return errors
}

function createCStyleTokenizer(config) {
    const keywords = new Set(config.keywords)
    const types = new Set(config.types)
    const constants = new Set(config.constants)

    return function tokenizeCStyleLine(line, state) {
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
                const end = scanQuotedString(line, index, char)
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

function cleanBraceHeader(header) {
    return String(header).replace(/\s+/g, ' ').trim()
}

function isBraceFunctionHeader(header, controlKeywords) {
    const trimmed = cleanBraceHeader(header)
    if (!trimmed.includes('(') || !trimmed.includes(')')) return false
    if (trimmed.startsWith('#')) return false
    if (/^template\b[^<>]*\b(class|struct|union|enum)\b/.test(trimmed)) return false

    const firstWordMatch = trimmed.match(/^[A-Za-z_]\w*/)
    const firstWord = firstWordMatch ? firstWordMatch[0] : ''
    if (controlKeywords.has(firstWord)) return false
    if (/^(class|struct|union|enum|interface|record|namespace|extern)\b/.test(trimmed)) return false

    return true
}

function findBraceFunctionAtCaret(doc, pos, language, options) {
    const controlKeywords = new Set((options && options.controlKeywords) || [])
    const caretLine = doc.lineAt(pos)
    const state = language.createState()
    const stack = []
    let statement = ''

    for (let lineNumber = 1; lineNumber <= caretLine.number; lineNumber++) {
        const line = doc.line(lineNumber)
        const tokens = language.tokenize(line.text, state)
        const masked = maskSyntaxLine(line.text, tokens)
        const limit = lineNumber === caretLine.number ? pos - line.from : masked.length
        const text = masked.slice(0, limit)

        if (/^\s*#/.test(text)) {
            statement = ''
            continue
        }

        for (const char of text) {
            if (char === ';') {
                statement = ''
            } else if (char === '{') {
                const header = cleanBraceHeader(statement)
                stack.push(isBraceFunctionHeader(header, controlKeywords) ? { kind: 'fn', header } : { kind: 'block' })
                statement = ''
            } else if (char === '}') {
                stack.pop()
                statement = ''
            } else {
                statement += char
            }
        }

        statement += '\n'
    }

    for (let index = stack.length - 1; index >= 0; index--) {
        if (stack[index].kind === 'fn') return stack[index].header
    }

    return null
}

let lastSyntaxBreadcrumbTabRef
let lastSyntaxBreadcrumbCaret = -1
let lastSyntaxBreadcrumbDoc = null
let lastSyntaxBreadcrumbHtml = null

function escapeSyntaxHtml(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function renderSyntaxHeaderHtml(language, header) {
    const tokens = language.tokenize(header, language.createState())
    let html = ''
    let cursor = 0

    for (const token of tokens) {
        if (token.start > cursor) html += escapeSyntaxHtml(header.slice(cursor, token.start))
        html += `<span class="dumb-token dumb-${token.type}">${escapeSyntaxHtml(header.slice(token.start, token.end))}</span>`
        cursor = token.end
    }

    if (cursor < header.length) html += escapeSyntaxHtml(header.slice(cursor))
    return html
}

function invalidateSyntaxBreadcrumb() {
    lastSyntaxBreadcrumbTabRef = undefined
}

function updateSyntaxBreadcrumb() {
    if (typeof view === 'undefined' || typeof activeTab === 'undefined' || typeof filenameLabel === 'undefined') return

    const tab = activeTab
    const language = activeSyntaxLanguage()

    const caret = view.state.selection.main.head
    const doc = view.state.doc

    if (tab === lastSyntaxBreadcrumbTabRef && caret === lastSyntaxBreadcrumbCaret && doc === lastSyntaxBreadcrumbDoc) return

    lastSyntaxBreadcrumbTabRef = tab
    lastSyntaxBreadcrumbCaret = caret
    lastSyntaxBreadcrumbDoc = doc

    if (!language) {
        if (lastSyntaxBreadcrumbHtml !== null && tab && !tab.welcome) filenameLabel.textContent = tab.name
        lastSyntaxBreadcrumbHtml = null
        return
    }

    const header = typeof language.breadcrumb === 'function' ? language.breadcrumb(doc, caret) : null
    const html = header
        ? escapeSyntaxHtml(tab.name) + ' -> ' + renderSyntaxHeaderHtml(language, header)
        : escapeSyntaxHtml(tab.name)

    if (html === lastSyntaxBreadcrumbHtml) return
    lastSyntaxBreadcrumbHtml = html
    filenameLabel.innerHTML = html
}

const syntaxIncludedCache = new Map()
const syntaxPendingIncludes = new Set()
let syntaxIncludeVersion = 0
let syntaxActiveView = null

function normalizeSyntaxPath(filePath) {
    return String(filePath).replace(/\\/g, '/')
}

function resolveSyntaxInclude(fromPath, includePath) {
    const normalizedInclude = normalizeSyntaxPath(includePath)
    const isAbsolute = /^[A-Za-z]:\//.test(normalizedInclude) || normalizedInclude.startsWith('/')

    let combined
    if (isAbsolute) {
        combined = normalizedInclude
    } else {
        const normalizedFrom = normalizeSyntaxPath(fromPath)
        const slashIndex = normalizedFrom.lastIndexOf('/')
        const directory = slashIndex === -1 ? '' : normalizedFrom.slice(0, slashIndex)
        combined = directory ? directory + '/' + normalizedInclude : normalizedInclude
    }

    const parts = []
    for (const part of combined.split('/')) {
        if (!part || part === '.') continue
        if (part === '..') {
            parts.pop()
            continue
        }
        parts.push(part)
    }

    return parts.join('/')
}

function syntaxParseIncludes(language, text) {
    const names = []
    const lines = syntaxTokenizedTextLines(language, text)

    for (const lineInfo of lines) {
        if (language.id === 'dumb') {
            for (let index = 0; index < lineInfo.tokens.length; index++) {
                const token = lineInfo.tokens[index]
                if (token.type !== 'keyword') continue
                if (lineInfo.text.slice(token.start, token.end) !== 'require') continue

                const nextToken = lineInfo.tokens[index + 1]
                if (!nextToken) continue

                const raw = lineInfo.text.slice(nextToken.start, nextToken.end)
                if (nextToken.type === 'module') {
                    names.push(raw.replace(/^:/, '').replace(/:$/, ''))
                } else if (nextToken.type === 'string') {
                    names.push(raw.replace(/^["']/, '').replace(/["']$/, ''))
                }
            }
            continue
        }

        if (lineInfo.tokens.length > 0 && lineInfo.tokens[0].type === 'preprocessor') {
            const match = lineInfo.text.match(/#\s*include\s*[<"]([^>"]+)[>"]/)
            if (match) names.push(match[1])
        }
    }

    return names
}

function syntaxIncludedTextsFor(language, doc) {
    if (typeof activeTab === 'undefined' || !activeTab || !activeTab.path) return []

    const openByPath = new Map()
    if (typeof fileStore !== 'undefined') {
        for (const path of Object.keys(fileStore)) {
            openByPath.set(normalizeSyntaxPath(path).toLowerCase(), fileStore[path] || '')
        }
    }

    const activePath = String(activeTab.path)
    const visited = new Set([normalizeSyntaxPath(activePath).toLowerCase()])
    const queue = [{ fromPath: activePath, text: doc.toString() }]
    const texts = []

    while (queue.length > 0 && texts.length < 50) {
        const item = queue.shift()

        for (const includeName of syntaxParseIncludes(language, item.text)) {
            if (language.id === 'dumb' && includeName === 'std') continue

            const includePath = language.id === 'dumb'
                ? (includeName.includes('.') || includeName.includes('/') || includeName.includes('\\') ? includeName : includeName + '.dumb')
                : includeName
            const resolved = resolveSyntaxInclude(item.fromPath, includePath)
            const key = resolved.toLowerCase()
            if (visited.has(key)) continue
            visited.add(key)

            if (openByPath.has(key)) {
                const text = openByPath.get(key)
                texts.push(text)
                queue.push({ fromPath: resolved, text })
                continue
            }

            if (syntaxIncludedCache.has(key)) {
                const cached = syntaxIncludedCache.get(key)
                if (cached !== null && cached !== undefined) {
                    texts.push(cached)
                    queue.push({ fromPath: resolved, text: cached })
                }
                continue
            }

            if (!syntaxPendingIncludes.has(key) && window.dumbAPI && window.dumbAPI.readFile) {
                syntaxPendingIncludes.add(key)
                window.dumbAPI.readFile(resolved).then(content => {
                    syntaxPendingIncludes.delete(key)
                    const text = content === null || content === undefined ? null : String(content)
                    syntaxIncludedCache.set(key, text)
                    if (text !== null) {
                        syntaxIncludeVersion += 1
                        if (syntaxActiveView) syntaxActiveView.dispatch({})
                    }
                }).catch(() => {
                    syntaxPendingIncludes.delete(key)
                    syntaxIncludedCache.set(key, null)
                })
            }
        }
    }

    return texts
}

function syntaxSplitTopLevel(text) {
    const parts = []
    let depth = 0
    let current = ''

    for (const char of String(text)) {
        if (char === '(' || char === '[' || char === '{' || char === '<') depth += 1
        else if (char === ')' || char === ']' || char === '}' || char === '>') depth = Math.max(0, depth - 1)

        if (char === ',' && depth === 0) {
            parts.push(current)
            current = ''
            continue
        }

        current += char
    }

    parts.push(current)
    return parts
}

function syntaxCParamType(paramText) {
    const trimmed = String(paramText).trim()
    if (!trimmed || trimmed === 'void' || trimmed === '...') return null

    const hasArray = /\[\s*\]\s*$/.test(trimmed)
    const pointer = trimmed.includes('*') || hasArray
    const withoutArray = trimmed.replace(/\[\s*\]\s*$/, '')
    const words = (withoutArray.match(/[\w:]+/g) || []).filter(word =>
        word !== 'const' && word !== 'volatile' && word !== 'static' && word !== 'register'
    )
    if (words.length === 0) return null

    const knownTypeWord = (word) =>
        ['void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned', 'bool', 'size_t', 'ssize_t', '_Bool', 'string', 'vector'].includes(word) ||
        /_t$/.test(word) ||
        /^[A-Z]/.test(word) ||
        word.includes('::')

    const typeWords = [...words]
    if (typeWords.length > 1 && !knownTypeWord(typeWords[typeWords.length - 1])) typeWords.pop()

    let base = typeWords.join(' ')
    if (base.includes('::')) base = base.split('::').pop()
    return base + (pointer ? '*' : '')
}

function syntaxParamCounts(paramsText, languageId) {
    const trimmed = String(paramsText).trim()
    if (!trimmed || trimmed === 'void') return { min: 0, max: 0, params: [] }

    const parts = syntaxSplitTopLevel(trimmed).map(part => part.trim()).filter(Boolean)
    if (parts.length === 0) return { min: 0, max: 0, params: [] }

    if (languageId === 'python') {
        let required = 0
        let variadic = false
        let total = 0
        const params = []

        parts.forEach((param, index) => {
            if (index === 0 && (param === 'self' || param === 'cls')) return
            if (param.startsWith('*')) {
                variadic = true
                return
            }
            total += 1
            if (!param.includes('=')) required += 1

            const colonIndex = param.indexOf(':')
            const annotation = colonIndex === -1 ? '' : param.slice(colonIndex + 1).split('=')[0].trim()
            params.push(annotation || null)
        })

        return { min: required, max: variadic ? null : total, params }
    }

    const variadic = parts[parts.length - 1] === '...'
    const count = variadic ? parts.length - 1 : parts.length

    if (languageId === 'dumb') {
        const dumbTypeWords = new Set(['void', 'char', 'int', 'float', 'double', 'str'])
        const params = parts.slice(0, count).map(part => {
            const words = part.match(/[A-Za-z_]\w*/g) || []
            return words.find(word => dumbTypeWords.has(word)) || null
        })
        return { min: count, max: variadic ? null : count, params }
    }

    return {
        min: count,
        max: variadic ? null : count,
        params: parts.slice(0, count).map(part => syntaxCParamType(part))
    }
}

function syntaxParseCallSignatures(text, languageId) {
    const signatures = new Map()
    const source = String(text)

    if (languageId === 'dumb') {
        for (const match of source.matchAll(/\bfn\s+(?:(?:void|char|int|float|double|str)\s*\*?\s*)?(\w+)\s*\(([^)]*)\)/g)) {
            signatures.set(match[1], syntaxParamCounts(match[2], languageId))
        }
        return signatures
    }

    if (languageId === 'python') {
        for (const match of source.matchAll(/^\s*(?:async\s+)?def\s+(\w+)\s*\(([^)]*)\)/gm)) {
            signatures.set(match[1], syntaxParamCounts(match[2], languageId))
        }
        return signatures
    }

    for (const match of source.matchAll(/(?:^|[\n;{}])\s*(?:[A-Za-z_][\w\*]*\s+)+([A-Za-z_]\w*)\s*\(([^()]*)\)\s*(?:\{|;)/g)) {
        if (!signatures.has(match[1])) {
            signatures.set(match[1], syntaxParamCounts(match[2], languageId))
        }
    }

    return signatures
}

function syntaxDisplayType(type) {
    const value = String(type || '')
    if (value === 'str') return 'string'
    if (value.endsWith('*') && value.slice(0, -1) === 'str') return 'string*'
    return value
}

function syntaxLiteralKind(expr, varTypes, languageId) {
    let text = String(expr).trim()
    if (text.startsWith('-') || text.startsWith('+')) text = text.slice(1).trim()

    if (text.startsWith('"')) return 'str'
    if (text.startsWith("'")) return languageId === 'python' ? 'str' : 'char'
    if (/^0[xX][0-9a-fA-F]+$/.test(text)) return 'int'
    if (/^\d[0-9A-Fa-f]*[hH]$/.test(text)) return 'int'
    if (/^(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return 'float'
    if (/^\d+$/.test(text)) return 'int'
    if (/^(?:true|false|True|False)$/.test(text)) return 'bool'

    if (/^[A-Za-z_]\w*$/.test(text) && varTypes && typeof varTypes.get === 'function') {
        const declaredType = varTypes.get(text)
        if (declaredType) return declaredType
    }

    return null
}

function syntaxTypesCompatible(paramType, argKind, languageId) {
    if (!paramType || !argKind) return true

    const paramPointer = paramType.includes('*')
    const paramBase = paramType.replace(/\*/g, '').trim()
    const argPointer = argKind.includes('*')
    const argBase = argKind.replace(/\*/g, '').trim()

    if (languageId === 'dumb') {
        return argBase === paramBase ||
            (argBase === 'int' && (paramBase === 'float' || paramBase === 'double')) ||
            (argBase === 'float' && paramBase === 'double')
    }

    if (argBase === paramBase) return argPointer === paramPointer || (paramBase === 'void' && paramPointer)
    if (paramBase === 'void' && paramPointer) return true
    if (argBase === 'str') return (paramBase === 'char' && paramPointer) || paramBase === 'string' || paramBase === 'str'
    if (argBase === 'char') return !paramPointer && (['char', 'int', 'long', 'short', 'unsigned', 'signed', 'uint8_t', 'int8_t'].includes(paramBase) || /^(?:u)?int8_t$/.test(paramBase))
    if (argBase === 'int') {
        if (paramPointer) return paramBase === 'void'
        return [
            'int', 'long', 'short', 'unsigned', 'signed', 'char', 'float', 'double',
            'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t',
            'int8_t', 'int16_t', 'int32_t', 'int64_t',
            'size_t', 'ssize_t', 'uint', 'ulong', 'ushort', 'bool'
        ].includes(paramBase) || /^(?:u)?int(?:8|16|32|64)_t$/.test(paramBase) || /^(?:unsigned|signed)\s+(?:int|long|short)$/.test(paramBase) || paramBase.includes('long')
    }
    if (argBase === 'float') return !paramPointer && ['float', 'double'].includes(paramBase)
    if (argBase === 'bool') return !paramPointer && ['bool', 'int'].includes(paramBase)

    return false
}

function syntaxCheckCalls(maskedText, signatures, originalText, context) {
    const errors = []
    const text = String(maskedText)
    const original = typeof originalText === 'string' ? originalText : text

    for (const match of text.matchAll(/([A-Za-z_]\w*)\s*\(/g)) {
        const name = match[1]
        const signature = signatures.get(name)
        if (!signature) continue

        const beforeIndex = match.index - 1
        if (beforeIndex >= 0 && (text[beforeIndex] === '.' || text[beforeIndex] === '~')) continue
        if (match.index >= 2 && text.slice(match.index - 2, match.index) === '::') continue

        const openIndex = match.index + match[0].length - 1
        let depth = 0
        let closeIndex = -1
        for (let index = openIndex; index < text.length; index++) {
            if (text[index] === '(') depth += 1
            else if (text[index] === ')') {
                depth -= 1
                if (depth === 0) {
                    closeIndex = index
                    break
                }
            }
        }
        if (closeIndex === -1) continue

        const argsStart = openIndex + 1
        const argsMasked = text.slice(argsStart, closeIndex)
        const argsOriginal = original.slice(argsStart, closeIndex)

        const segments = []
        let segmentStart = 0
        let segmentDepth = 0
        const countSegment = (segmentEnd) => {
            const maskedSegment = argsMasked.slice(segmentStart, segmentEnd)
            const originalSegment = argsOriginal.slice(segmentStart, segmentEnd)
            if (maskedSegment.trim() || originalSegment.trim()) segments.push([segmentStart, segmentEnd])
        }

        for (let index = 0; index <= argsMasked.length; index++) {
            const char = argsMasked[index]
            if (index === argsMasked.length || (char === ',' && segmentDepth === 0)) {
                countSegment(index)
                segmentStart = index + 1
                continue
            }
            if (char === '(' || char === '[' || char === '{' || char === '<') segmentDepth += 1
            else if (char === ')' || char === ']' || char === '}' || char === '>') segmentDepth = Math.max(0, segmentDepth - 1)
        }

        const argCount = segments.length

        if (argCount < signature.min || (signature.max !== null && argCount > signature.max)) {
            const expected = signature.max === null
                ? 'at least ' + signature.min
                : String(signature.min)
            errors.push({
                from: match.index,
                to: match.index + name.length,
                message: "Function '" + name + "' expects " + expected + " argument(s), but got " + argCount
            })
        }

        if (context && Array.isArray(signature.params)) {
            segments.forEach(([segStart, segEnd], segmentIndex) => {
                const paramType = signature.params[segmentIndex]
                if (!paramType) return

                const segmentOriginal = argsOriginal.slice(segStart, segEnd)
                const argKind = syntaxLiteralKind(segmentOriginal, context.varTypes, context.languageId)
                if (!argKind) return
                if (syntaxTypesCompatible(paramType, argKind, context.languageId)) return

                const leadingSpaces = segmentOriginal.length - segmentOriginal.trimStart().length
                const trailingSpaces = segmentOriginal.length - segmentOriginal.trimEnd().length
                errors.push({
                    from: argsStart + segStart + leadingSpaces,
                    to: argsStart + segEnd - trailingSpaces,
                    message: "Argument " + (segmentIndex + 1) + " of '" + name + "' expects " +
                        syntaxDisplayType(paramType) + ", but got " + syntaxDisplayType(argKind)
                })
            })
        }
    }

    return errors
}

let syntaxDiagnosticCache = { doc: null, language: null, includeVersion: -1, list: [] }

function syntaxDiagnostics(state, language) {
    if (!language || typeof language.diagnostics !== 'function') return []

    if (syntaxDiagnosticCache.doc === state.doc && syntaxDiagnosticCache.language === language && syntaxDiagnosticCache.includeVersion === syntaxIncludeVersion) {
        return syntaxDiagnosticCache.list
    }

    const doc = state.doc
    const helpers = {
        lines: () => syntaxTokenizedLines(language, doc),
        linesForText: (text) => syntaxTokenizedTextLines(language, text),
        includes: () => syntaxParseIncludes(language, doc.toString()),
        includedTexts: () => syntaxIncludedTextsFor(language, doc),
        otherTexts: () => {
            if (typeof fileStore === 'undefined') return []
            const activePath = typeof activeTab !== 'undefined' && activeTab ? activeTab.path : null
            return Object.keys(fileStore)
                .filter(path => path !== activePath && syntaxLanguageForPath(path) === language)
                .map(path => fileStore[path] || '')
        },
        wordAt: (pos) => syntaxWordAt(doc, pos)
    }

    let rawList = []
    try {
        rawList = language.diagnostics(doc, helpers) || []
    } catch (error) {
        rawList = []
    }

    const list = []
    for (const item of rawList) {
        if (!item || typeof item.message !== 'string' || !item.message) continue
        const from = Math.max(0, Math.min(doc.length, Number(item.from) || 0))
        const to = Math.max(from, Math.min(doc.length, Number(item.to) || from))
        if (to <= from) continue
        list.push({ from, to, message: item.message })
    }

    syntaxDiagnosticCache = { doc, language, includeVersion: syntaxIncludeVersion, list }
    return list
}

const syntaxErrorHover = SyntaxHoverTooltip((editorView, pos) => {
    const language = activeSyntaxLanguage()
    if (!language) return null

    const diagnostics = syntaxDiagnostics(editorView.state, language)
    const diagnostic = diagnostics.find(item => pos >= item.from && pos <= item.to)
    if (!diagnostic) return null

    const firstLineEnd = editorView.state.doc.line(1).to

    return {
        pos: diagnostic.from,
        end: diagnostic.to,
        above: diagnostic.from > firstLineEnd,
        create() {
            const dom = document.createElement('div')
            dom.className = 'syntax-error-tooltip'
            dom.textContent = diagnostic.message
            return { dom }
        }
    }
}, { hoverTime: 200 })

let completionItems = []
let completionIndex = 0
let completionRange = null
let completionDom = null
let completionView = null

function hideSyntaxCompletions() {
    completionItems = []
    completionRange = null
    if (completionDom) completionDom.style.display = 'none'
}

function ensureSyntaxCompletionDom() {
    if (completionDom && document.contains(completionDom)) return completionDom

    completionDom = document.createElement('div')
    completionDom.className = 'syntax-completions'
    completionDom.style.display = 'none'

    const host = document.getElementById('codeEditor') || document.body
    host.appendChild(completionDom)
    return completionDom
}

function renderSyntaxCompletionLabelHtml(language, label) {
    const sample = /^[A-Za-z_][\w]*$/.test(label) ? label + '(' : label
    const tokens = language.tokenize(sample, language.createState())
    let html = ''
    let cursor = 0

    for (const token of tokens) {
        if (token.start >= label.length) break
        const end = Math.min(token.end, label.length)
        if (token.start > cursor) html += escapeSyntaxHtml(label.slice(cursor, Math.min(token.start, label.length)))
        html += `<span class="dumb-token dumb-${token.type}">${escapeSyntaxHtml(label.slice(token.start, end))}</span>`
        cursor = end
    }

    if (cursor < label.length) html += escapeSyntaxHtml(label.slice(cursor))
    return html
}

function caretInSyntaxStringOrComment(language, doc, pos) {
    const lines = syntaxTokenizedLines(language, doc)
    const lineInfo = lines.find(item => pos >= item.from && pos <= item.to)
    if (!lineInfo) return false

    return lineInfo.tokens.some(token =>
        (token.type === 'string' || token.type === 'comment') &&
        pos > lineInfo.from + token.start && pos <= lineInfo.from + token.end
    )
}

function refreshSyntaxCompletions(editorView) {
    completionView = editorView

    const language = activeSyntaxLanguage()
    if (!language || !language.completions) {
        hideSyntaxCompletions()
        return
    }

    const state = editorView.state
    const selection = state.selection.main
    if (!selection.empty) {
        hideSyntaxCompletions()
        return
    }

    const pos = selection.head
    const wordInfo = syntaxWordAt(state.doc, pos)
    if (!wordInfo || !wordInfo.word) {
        hideSyntaxCompletions()
        return
    }

    if (caretInSyntaxStringOrComment(language, state.doc, pos)) {
        hideSyntaxCompletions()
        return
    }

    const helpers = {
        lines: () => syntaxTokenizedLines(language, state.doc),
        linesForText: (text) => syntaxTokenizedTextLines(language, text),
        includes: () => syntaxParseIncludes(language, state.doc.toString()),
        includedTexts: () => syntaxIncludedTextsFor(language, state.doc),
        wordAt: (targetPos) => syntaxWordAt(state.doc, targetPos)
    }

    let rawItems = []
    try {
        rawItems = typeof language.completions === 'function'
            ? language.completions(state.doc, pos, wordInfo.word, helpers) || []
            : language.completions || []
    } catch (error) {
        rawItems = []
    }

    const prefix = wordInfo.word.toLowerCase()
    const fullWord = state.doc.sliceString(wordInfo.from, wordInfo.to)
    const items = []

    for (const item of rawItems) {
        const normalized = typeof item === 'string' ? { label: item, insert: item } : item
        if (!normalized || typeof normalized.label !== 'string' || !normalized.label) continue
        if (!normalized.label.toLowerCase().startsWith(prefix)) continue
        if (normalized.label === fullWord) continue
        items.push({
            label: normalized.label,
            insert: typeof normalized.insert === 'string' ? normalized.insert : normalized.label,
            detail: typeof normalized.detail === 'string' ? normalized.detail : ''
        })
    }

    if (items.length === 0) {
        hideSyntaxCompletions()
        return
    }

    completionItems = items
    completionIndex = 0
    completionRange = { from: wordInfo.from, to: wordInfo.to }

    const dom = ensureSyntaxCompletionDom()
    dom.innerHTML = ''

    items.forEach((item, index) => {
        const element = document.createElement('div')
        element.className = 'syntax-completion-item' + (index === completionIndex ? ' active' : '')
        element.innerHTML = '<span>' + renderSyntaxCompletionLabelHtml(language, item.label) + '</span>' +
            (item.detail ? '<span class="syntax-completion-detail">' + escapeSyntaxHtml(item.detail) + '</span>' : '')
        element.addEventListener('mousedown', (event) => {
            event.preventDefault()
            acceptSyntaxCompletion(index)
        })
        dom.appendChild(element)
    })

    dom.style.display = 'block'

    const coords = editorView.coordsAtPos(wordInfo.from)
    if (!coords) return

    const host = dom.parentElement || document.body
    const hostRect = host.getBoundingClientRect()
    const zoom = parseFloat(document.body.style.zoom) / 100 || 1
    const left = (coords.left - hostRect.left) / zoom
    const topBelow = (coords.bottom - hostRect.top) / zoom + 4
    const menuHeight = dom.offsetHeight / zoom
    const hostHeight = hostRect.height / zoom
    const top = topBelow + menuHeight > hostHeight
        ? Math.max(0, (coords.top - hostRect.top) / zoom - menuHeight - 4)
        : topBelow

    dom.style.left = left + 'px'
    dom.style.top = top + 'px'
}

function moveSyntaxCompletionSelection(delta) {
    if (completionItems.length === 0 || !completionDom) return false

    completionIndex = (completionIndex + delta + completionItems.length) % completionItems.length
    const elements = completionDom.querySelectorAll('.syntax-completion-item')
    elements.forEach((element, index) => element.classList.toggle('active', index === completionIndex))

    const activeElement = elements[completionIndex]
    if (activeElement) activeElement.scrollIntoView({ block: 'nearest' })

    return true
}

function acceptSyntaxCompletion(index) {
    if (!completionView || !completionRange || completionItems.length === 0) return false

    const itemIndex = typeof index === 'number' ? index : completionIndex
    const item = completionItems[itemIndex]
    if (!item) return false

    const insertText = item.insert
    completionView.dispatch({
        changes: { from: completionRange.from, to: completionRange.to, insert: insertText },
        selection: { anchor: completionRange.from + insertText.length }
    })
    hideSyntaxCompletions()
    completionView.focus()
    return true
}

const syntaxCompletionListener = SyntaxEditorView.updateListener.of((update) => {
    if (update.docChanged) refreshSyntaxCompletions(update.view)
})

const syntaxCompletionKeys = SyntaxPrec.highest(SyntaxKeymap.of([
    {
        key: 'ArrowDown',
        run(editorView) {
            if (completionItems.length === 0) return false
            return moveSyntaxCompletionSelection(1)
        }
    },
    {
        key: 'ArrowUp',
        run(editorView) {
            if (completionItems.length === 0) return false
            return moveSyntaxCompletionSelection(-1)
        }
    },
    {
        key: 'Escape',
        run(editorView) {
            if (completionItems.length === 0) return false
            hideSyntaxCompletions()
            return true
        }
    }
]))

const syntaxCompletionBlur = SyntaxEditorView.domEventHandlers({
    blur() {
        hideSyntaxCompletions()
    }
})

const syntaxPlugin = SyntaxViewPlugin.fromClass(class {
    constructor(view) {
        this.language = activeSyntaxLanguage()
        this.includeVersion = syntaxIncludeVersion
        syntaxActiveView = view
        this.decorations = this.buildDecorations(view)
    }

    update(update) {
        const language = activeSyntaxLanguage()
        syntaxActiveView = update.view

        if (update.docChanged || update.viewportChanged || language !== this.language || syntaxIncludeVersion !== this.includeVersion) {
            this.language = language
            this.includeVersion = syntaxIncludeVersion
            this.decorations = this.buildDecorations(update.view)
        }
    }

    buildDecorations(view) {
        const language = this.language
        if (!language) return SyntaxDecoration.none

        const decorations = []
        const doc = view.state.doc
        const visibleRanges = view.visibleRanges
        const state = language.createState()

        for (const diagnostic of syntaxDiagnostics(view.state, language)) {
            const isVisible = visibleRanges.some(range => diagnostic.to >= range.from && diagnostic.from <= range.to)
            if (!isVisible) continue
            decorations.push(
                SyntaxDecoration.mark({ class: 'syntax-error' })
                    .range(diagnostic.from, diagnostic.to)
            )
        }

        for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber++) {
            const line = doc.line(lineNumber)
            const tokens = language.tokenize(line.text, state)

            const isVisible = visibleRanges.some(range => line.to >= range.from && line.from <= range.to)
            if (!isVisible) continue

            for (const token of tokens) {
                if (token.start >= token.end) continue
                decorations.push(
                    SyntaxDecoration.mark({ class: 'dumb-token dumb-' + token.type })
                        .range(line.from + token.start, line.from + token.end)
                )
            }
        }

        return SyntaxDecoration.set(decorations, true)
    }
}, {
    decorations: plugin => plugin.decorations
})

const defaultIndentConfig = {
    unit: '\t',
    increaseAfter: (line) => line.trimEnd().endsWith('{'),
    closers: '}'
}

function activeIndentConfig() {
    const language = activeSyntaxLanguage()
    return (language && language.indent) || defaultIndentConfig
}

function activeIndentUnit(doc) {
    return '\t'
}

function spacesToTabs(text) {
    return String(text).replace(/^ +/gm, (spaces) => '\t'.repeat(Math.max(1, Math.round(spaces.length / 4))))
}

const syntaxAutoIndent = SyntaxPrec.highest(SyntaxKeymap.of([{
    key: "Enter",
    run(editorView) {
        if (typeof activeTab !== "undefined" && activeTab && activeTab.media) return true

        if (completionItems.length > 0 && acceptSyntaxCompletion()) return true

        const config = activeIndentConfig()
        const unit = '\t'
        const state = editorView.state
        const sel = state.selection.main
        const pos = sel.head
        const line = state.doc.lineAt(pos)
        const textBeforeCursor = state.doc.sliceString(line.from, pos)

        const indentMatch = textBeforeCursor.match(/^(\s*)/)
        const indent = indentMatch ? indentMatch[1] : ""
        const increase = typeof config.increaseAfter === 'function'
            ? config.increaseAfter(textBeforeCursor)
            : textBeforeCursor.trimEnd().endsWith("{")
        const increasedIndent = increase ? indent + unit : indent

        let dedent = indent
        if (increasedIndent.endsWith(unit) && unit.length > 0) dedent = increasedIndent.slice(0, increasedIndent.length - unit.length)
        else if (increasedIndent.endsWith("\t")) dedent = increasedIndent.slice(0, -1)
        else if (increasedIndent.endsWith("    ")) dedent = increasedIndent.slice(0, -4)

        const afterCursor = state.doc.sliceString(pos)
        const closers = config.closers || '}'
        const firstAfter = afterCursor.trim().charAt(0)

        if (sel.empty && firstAfter && closers.includes(firstAfter)) {
            const leadingWhitespace = afterCursor.match(/^\s*/)[0]
            const insert = "\n" + increasedIndent + "\n" + dedent
            editorView.dispatch({
                changes: { from: sel.from, to: pos + leadingWhitespace.length, insert },
                selection: { anchor: sel.from + 1 + increasedIndent.length }
            })
        } else {
            const insert = "\n" + increasedIndent
            editorView.dispatch({
                changes: { from: sel.from, to: sel.to, insert },
                selection: { anchor: sel.from + insert.length }
            })
        }

        return true
    }
}, {
    key: "Backspace",
    run(editorView) {
        if (typeof activeTab !== "undefined" && activeTab && activeTab.media) return false

        const state = editorView.state
        const sel = state.selection.main
        if (!sel.empty || sel.from === sel.to) return false

        const line = state.doc.lineAt(sel.head)
        if (sel.head <= line.from) return false

        const textBeforeCursor = state.doc.sliceString(line.from, sel.head)
        if (!/^\s*$/.test(textBeforeCursor)) return false
        if (!textBeforeCursor.endsWith('\t')) return false

        editorView.dispatch({
            changes: { from: sel.head - 1, to: sel.head, insert: "" },
            selection: { anchor: sel.head - 1 }
        })

        return true
    }
}]))

window.DumbSyntax = {
    registerLanguage: registerSyntaxLanguage,
    languageForPath: syntaxLanguageForPath,
    activeLanguage: activeSyntaxLanguage,
    scanQuoted: scanQuotedString,
    maskLine: maskSyntaxLine,
    tokenizedLines: syntaxTokenizedLines,
    checkBrackets: checkSyntaxBrackets,
    closestMatch: syntaxClosestMatch,
    displayType: syntaxDisplayType,
    parseCallSignatures: syntaxParseCallSignatures,
    checkCalls: syntaxCheckCalls,
    createCStyleTokenizer,
    findBraceFunctionAtCaret,
    activeIndentConfig,
    activeIndentUnit,
    spacesToTabs
}
