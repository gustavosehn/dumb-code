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

            const end = DumbSyntax.scanQuoted(line, stringStart, quoteChar)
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

function readPythonHeader(doc, lineNumber) {
    const firstLine = doc.line(lineNumber)
    const tokens = tokenizePythonLine(firstLine.text, { inTriple: null })
    const commentToken = tokens.find(token => token.type === 'comment')
    let header = (commentToken ? firstLine.text.slice(0, commentToken.start) : firstLine.text).trim()

    let currentLineNumber = lineNumber
    while (currentLineNumber < doc.lines) {
        const opens = (header.match(/\(/g) || []).length
        const closes = (header.match(/\)/g) || []).length
        if (opens <= closes) break

        currentLineNumber += 1
        header += ' ' + doc.line(currentLineNumber).text.trim()
    }

    return header.replace(/\s+/g, ' ').replace(/:\s*$/, '').trim()
}

function findPythonFunctionAtCaret(doc, pos) {
    const caretLine = doc.lineAt(pos)
    const targetIndent = (caretLine.text.match(/^\s*/) || [''])[0].length

    for (let lineNumber = caretLine.number; lineNumber >= 1; lineNumber--) {
        const line = doc.line(lineNumber)
        const tokens = tokenizePythonLine(line.text, { inTriple: null })
        const masked = DumbSyntax.maskLine(line.text, tokens)
        const match = masked.match(/^(\s*)(?:async\s+)?(?:def|class)\b/)
        if (!match) continue

        const indent = match[1].length
        if (lineNumber === caretLine.number || indent < targetIndent) {
            return readPythonHeader(doc, lineNumber)
        }
    }

    return null
}

const pythonBuiltins = new Set([
    'print', 'input', 'len', 'range', 'str', 'int', 'float', 'bool', 'list', 'dict', 'set', 'tuple',
    'type', 'isinstance', 'open', 'repr', 'enumerate', 'zip', 'map', 'filter', 'sum', 'min', 'max',
    'abs', 'sorted', 'reversed', 'super', 'object', 'Exception', 'ValueError', 'TypeError',
    'RuntimeError', 'KeyError', 'IndexError', 'AttributeError', 'ImportError', 'OSError', 'FileNotFoundError'
])

function findPythonErrors(doc, helpers) {
    const lines = helpers.lines()
    const errors = DumbSyntax.checkBrackets(lines)
    let depth = 0

    for (const lineInfo of lines) {
        const depthBefore = depth
        for (const char of lineInfo.masked) {
            if (char === '(' || char === '[' || char === '{') depth += 1
            else if (char === ')' || char === ']' || char === '}') depth -= 1
        }

        const trimmed = lineInfo.masked.trim()
        if (
            depthBefore === 0 &&
            /^(async\s+def|def|class|if|elif|else|while|for|try|except|finally|with)\b/.test(trimmed) &&
            !trimmed.endsWith(':') &&
            !trimmed.endsWith('\\')
        ) {
            errors.push({
                from: Math.max(lineInfo.from, lineInfo.to - 1),
                to: lineInfo.to,
                message: "Expected ':'"
            })
        }
    }

    const signatures = new Map()
    const maskedTexts = lines.map(line => line.masked)
    for (const text of helpers.includedTexts()) {
        maskedTexts.push(helpers.linesForText(text).map(line => line.masked).join('\n'))
    }
    for (const text of maskedTexts) {
        for (const [name, signature] of DumbSyntax.parseCallSignatures(text, 'python')) {
            signatures.set(name, signature)
        }
    }
    errors.push(...DumbSyntax.checkCalls(lines.map(line => line.masked).join('\n'), signatures, lines.map(line => line.text).join('\n'), { languageId: 'python' }))

    const knownPythonNames = new Set(pythonBuiltins)
    for (const text of maskedTexts) {
        for (const match of text.matchAll(/^\s*(?:async\s+)?(?:def|class)\s+(\w+)/gm)) knownPythonNames.add(match[1])
        for (const match of text.matchAll(/^\s*import\s+(.+)$/gm)) {
            for (const part of match[1].split(',')) {
                const segments = part.trim().split(/\s+as\s+/)
                const alias = segments[segments.length - 1].trim().split('.')[0]
                if (alias) knownPythonNames.add(alias)
            }
        }
        for (const match of text.matchAll(/^\s*from\s+[\w.]+\s+import\s+([^\n]+)$/gm)) {
            for (const part of match[1].replace(/[()\\]/g, '').split(',')) {
                const segments = part.trim().split(/\s+as\s+/)
                const alias = segments[segments.length - 1].trim()
                if (alias && alias !== '*') knownPythonNames.add(alias)
            }
        }
        for (const match of text.matchAll(/^\s*(?:async\s+)?def\s+\w+\s*\(([^)]*)\)/gm)) {
            for (const param of match[1].split(',')) {
                const wordMatch = param.trim().match(/^[A-Za-z_]\w*/)
                if (wordMatch) knownPythonNames.add(wordMatch[0])
            }
        }
        for (const lineText of text.split('\n')) {
            const assignMatch = lineText.match(/^\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*=(?!=)/)
            if (assignMatch) {
                for (const name of assignMatch[1].split(',')) knownPythonNames.add(name.trim())
            }
            const annotationMatch = lineText.match(/^\s*([A-Za-z_]\w*)\s*:/)
            if (annotationMatch) knownPythonNames.add(annotationMatch[1])
            const forMatch = lineText.match(/\bfor\s+([A-Za-z_][\w\s,]*?)\s+in\b/)
            if (forMatch) {
                for (const name of forMatch[1].match(/[A-Za-z_]\w*/g) || []) knownPythonNames.add(name)
            }
            for (const match of lineText.matchAll(/\bas\s+([A-Za-z_]\w*)/g)) knownPythonNames.add(match[1])
            for (const match of lineText.matchAll(/\blambda\s+([^:]*):/g)) {
                for (const param of match[1].split(',')) {
                    const wordMatch = param.trim().match(/^(?:\*\*)?([A-Za-z_]\w*)/)
                    if (wordMatch) knownPythonNames.add(wordMatch[1])
                }
            }
        }
    }

    for (const lineInfo of lines) {
        for (const token of lineInfo.tokens) {
            if (token.type !== 'function') continue
            if (lineInfo.masked[token.start - 1] === '.') continue

            const word = lineInfo.text.slice(token.start, token.end)
            if (knownPythonNames.has(word)) continue

            const suggestion = DumbSyntax.closestMatch(word, [...knownPythonNames])
            errors.push({
                from: lineInfo.from + token.start,
                to: lineInfo.from + token.end,
                message: "Call to undeclared function '" + word + "'" +
                    (suggestion ? ". Did you mean '" + suggestion + "'?" : '')
            })
        }
    }

    return errors
}

DumbSyntax.registerLanguage({
    id: 'python',
    extensions: ['py', 'pyw'],
    icon: { glyph: '\uE606' },
    createState: () => ({ inTriple: null }),
    tokenize: tokenizePythonLine,
    breadcrumb: findPythonFunctionAtCaret,
    diagnostics: findPythonErrors,
    completions: (doc, pos, prefix, helpers) => {
        const maskedTexts = [helpers.lines().map(line => line.masked).join('\n')]
        for (const text of helpers.includedTexts()) {
            maskedTexts.push(helpers.linesForText(text).map(line => line.masked).join('\n'))
        }

        const declared = new Set()
        for (const text of maskedTexts) {
            for (const match of text.matchAll(/^\s*(?:async\s+)?(?:def|class)\s+(\w+)/gm)) declared.add(match[1])
            for (const match of text.matchAll(/^\s*import\s+(.+)$/gm)) {
                for (const part of match[1].split(',')) {
                    const segments = part.trim().split(/\s+as\s+/)
                    const alias = segments[segments.length - 1].trim().split('.')[0]
                    if (alias) declared.add(alias)
                }
            }
            for (const match of text.matchAll(/^\s*from\s+[\w.]+\s+import\s+([^\n]+)$/gm)) {
                for (const part of match[1].replace(/[()\\]/g, '').split(',')) {
                    const segments = part.trim().split(/\s+as\s+/)
                    const alias = segments[segments.length - 1].trim()
                    if (alias && alias !== '*') declared.add(alias)
                }
            }
        }

        return [...new Set([
            ...declared,
            ...pythonBuiltins,
            'def', 'class', 'if', 'elif', 'else', 'for', 'while', 'return',
            'import', 'from', 'try', 'except', 'finally', 'with', 'True', 'False', 'None'
        ])]
    },
    indent: {
        unit: '\t',
        increaseAfter: (line) => line.trimEnd().endsWith(':'),
        closers: ')]}'
    }
})
