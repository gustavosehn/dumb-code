const cKeywords = [
    'auto', 'break', 'case', 'const', 'continue', 'default', 'do', 'else', 'enum', 'extern', 'for',
    'goto', 'if', 'inline', 'register', 'restrict', 'return', 'sizeof', 'static', 'struct', 'switch',
    'typedef', 'union', 'volatile', 'while'
]
const cTypes = ['void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned', '_Bool']
const cConstants = ['NULL', 'true', 'false']
const cFunctions = [
    'printf', 'fprintf', 'sprintf', 'snprintf', 'puts', 'putchar', 'scanf', 'sscanf', 'fgets', 'fputs',
    'getchar', 'malloc', 'calloc', 'realloc', 'free', 'exit', 'strlen', 'strcpy', 'strncpy', 'strcat',
    'strcmp', 'strchr', 'memcpy', 'memset', 'memcmp', 'atoi', 'atof', 'abs'
]

const cHeaderFunctions = {
    'stdio.h': ['printf', 'fprintf', 'sprintf', 'snprintf', 'puts', 'putchar', 'scanf', 'sscanf', 'fgets', 'fputs', 'getchar', 'putc', 'getc', 'perror'],
    'cstdio': ['printf', 'fprintf', 'sprintf', 'snprintf', 'puts', 'putchar', 'scanf', 'sscanf', 'fgets', 'fputs', 'getchar', 'putc', 'getc', 'perror'],
    'stdlib.h': ['malloc', 'calloc', 'realloc', 'free', 'exit', 'abort', 'atoi', 'atol', 'atof', 'abs', 'labs', 'qsort'],
    'cstdlib': ['malloc', 'calloc', 'realloc', 'free', 'exit', 'abort', 'atoi', 'atol', 'atof', 'abs', 'labs', 'qsort'],
    'string.h': ['strlen', 'strcpy', 'strncpy', 'strcat', 'strncat', 'strcmp', 'strncmp', 'strchr', 'strstr', 'memcpy', 'memmove', 'memset', 'memcmp'],
    'cstring': ['strlen', 'strcpy', 'strncpy', 'strcat', 'strncat', 'strcmp', 'strncmp', 'strchr', 'strstr', 'memcpy', 'memmove', 'memset', 'memcmp'],
    'math.h': ['sqrt', 'pow', 'sin', 'cos', 'tan', 'log', 'log10', 'exp', 'fabs', 'floor', 'ceil', 'fmod'],
    'cmath': ['sqrt', 'pow', 'sin', 'cos', 'tan', 'log', 'log10', 'exp', 'fabs', 'floor', 'ceil', 'fmod']
}

const tokenizeCLine = DumbSyntax.createCStyleTokenizer({
    keywords: cKeywords,
    types: cTypes,
    constants: cConstants
})

function createCState() {
    return { inBlockComment: false }
}

function collectCLikeDeclaredNames(maskedLines, config) {
    const declared = new Set()
    const typeWords = new Set(config.types)
    const keywordWords = new Set(config.keywords)

    for (const text of maskedLines) {
        const fnMatch = text.match(/^\s*(?:[A-Za-z_][\w\*]*\s+)+([A-Za-z_]\w*)\s*\(([^)]*)\)/)
        if (fnMatch && !keywordWords.has(fnMatch[1])) {
            declared.add(fnMatch[1])
            for (const param of fnMatch[2].split(',')) {
                const words = param.match(/[A-Za-z_]\w*/g) || []
                const name = words.filter(word => !typeWords.has(word) && !keywordWords.has(word) && !/_t$/.test(word)).pop()
                if (name) declared.add(name)
            }
        }

        for (const match of text.matchAll(/\b(?:void|char|short|int|long|float|double|signed|unsigned|bool|size_t|ssize_t)\s*\*?\s*([A-Za-z_]\w*)/g)) {
            declared.add(match[1])
        }

        for (const match of text.matchAll(/\b\w+_t\s*\*?\s*([A-Za-z_]\w*)/g)) {
            declared.add(match[1])
        }

        for (const match of text.matchAll(/\(\s*\*\s*([A-Za-z_]\w*)\s*\)/g)) {
            declared.add(match[1])
        }

        for (const match of text.matchAll(/\b(?:struct|enum|union)\s+([A-Za-z_]\w*)/g)) {
            declared.add(match[1])
        }

        if (/^\s*typedef\b/.test(text)) {
            const words = text.match(/[A-Za-z_]\w*/g) || []
            const name = words[words.length - 1]
            if (name) declared.add(name)
        }

        if (config.isCpp) {
            for (const match of text.matchAll(/\b(?:class|namespace)\s+([A-Za-z_]\w*)/g)) {
                declared.add(match[1])
            }
            for (const match of text.matchAll(/\busing\s+([A-Za-z_]\w*)\s*=/g)) {
                declared.add(match[1])
            }
        }
    }

    return declared
}

function findMissingSemicolonsCStyle(lines) {
    const errors = []

    for (let index = 0; index < lines.length; index++) {
        const lineInfo = lines[index]
        const masked = lineInfo.masked
        const trimmed = masked.trim()
        if (!trimmed) continue
        if (lineInfo.tokens.length > 0 && lineInfo.tokens[0].type === 'preprocessor') continue
        if (trimmed.endsWith(';') || trimmed.endsWith('{') || trimmed.endsWith('}')) continue
        if (/^(if|else|for|while)\b/.test(trimmed)) continue
        const lastChar = trimmed.charAt(trimmed.length - 1)
        if (lastChar === ',' || lastChar === '(' || lastChar === '[') continue
        if (/[+\-*\/%=<>!&|?:.\\]$/.test(trimmed)) continue

        let next = null
        for (let nextIndex = index + 1; nextIndex < lines.length; nextIndex++) {
            if (lines[nextIndex].masked.trim()) {
                next = lines[nextIndex]
                break
            }
        }

        if (next) {
            const nextTrimmed = next.masked.trim()
            if (nextTrimmed.startsWith('{') || nextTrimmed.startsWith(')') ||
                nextTrimmed.startsWith(']') || nextTrimmed.startsWith('}')) continue
            if (/^[.\-+*\/%<>=&|?:]/.test(nextTrimmed)) continue
        }

        const endOffset = masked.trimEnd().length
        errors.push({
            from: lineInfo.from + endOffset - 1,
            to: lineInfo.from + endOffset,
            message: "Missing ';'"
        })
    }

    return errors
}

function findCLikeErrors(doc, helpers, config) {
    const lines = helpers.lines()
    const errors = DumbSyntax.checkBrackets(lines)

    const maskedLines = lines.map(line => line.masked)
    for (const text of helpers.includedTexts()) {
        for (const line of helpers.linesForText(text)) maskedLines.push(line.masked)
    }

    const declared = collectCLikeDeclaredNames(maskedLines, config)
    const known = new Set([...config.keywords, ...config.types, ...config.constants, ...declared])

    const includedNames = new Set(helpers.includes().map(name => String(name).toLowerCase()))
    for (const text of helpers.includedTexts()) {
        for (const match of text.matchAll(/#\s*include\s*[<"]([^>"]+)[>"]/g)) {
            includedNames.add(match[1].toLowerCase())
        }
    }
    for (const includeName of includedNames) {
        const headerFunctions = config.headerFunctions[includeName.split('/').pop()]
        if (headerFunctions) {
            for (const fnName of headerFunctions) known.add(fnName)
        }
    }

    for (const lineInfo of lines) {
        const isPreprocessorLine = lineInfo.tokens.length > 0 && lineInfo.tokens[0].type === 'preprocessor'

        for (const token of lineInfo.tokens) {
            if (token.type !== 'variable' && token.type !== 'function') continue
            if (isPreprocessorLine) continue

            const before = lineInfo.masked[token.start - 1] || ''
            const beforeTwo = lineInfo.masked.slice(Math.max(0, token.start - 2), token.start)
            if (before === '.' || beforeTwo === '::' || before === '~') continue
            if (lineInfo.masked[token.end] === ':') continue

            const word = lineInfo.text.slice(token.start, token.end)
            const from = lineInfo.from + token.start
            const to = lineInfo.from + token.end

            if (known.has(word)) continue

            const suggestion = DumbSyntax.closestMatch(word, [...known])
            errors.push({
                from,
                to,
                message: (token.type === 'function'
                    ? "Call to undeclared function '" + word + "'"
                    : "Unknown identifier '" + word + "'") +
                    (suggestion ? ". Did you mean '" + suggestion + "'?" : '')
            })
        }
    }

    const varTypesC = new Map()
    for (const text of maskedLines) {
        for (const match of text.matchAll(/\b(unsigned\s+int|unsigned\s+long|long\s+long|long\s+double|void|char|short|int|long|float|double|signed|unsigned|bool|size_t|ssize_t)\s*(\*?)\s*([A-Za-z_]\w*)/g)) {
            if (!varTypesC.has(match[3])) varTypesC.set(match[3], match[1].replace(/\s+/g, ' ') + match[2])
        }
        for (const match of text.matchAll(/\b(\w+_t)\s*(\*?)\s*([A-Za-z_]\w*)/g)) {
            if (!varTypesC.has(match[3])) varTypesC.set(match[3], match[1] + match[2])
        }
    }

    const signatures = new Map()
    for (const text of maskedLines) {
        for (const [name, signature] of DumbSyntax.parseCallSignatures(text, config.isCpp ? 'cpp' : 'c')) {
            signatures.set(name, signature)
        }
    }
    errors.push(...DumbSyntax.checkCalls(lines.map(line => line.masked).join('\n'), signatures, lines.map(line => line.text).join('\n'), { languageId: config.isCpp ? 'cpp' : 'c', varTypes: varTypesC }))

    errors.push(...findMissingSemicolonsCStyle(lines))
    return errors
}

function collectCLikeCompletions(helpers, config) {
    const includedTexts = helpers.includedTexts()
    const maskedLines = helpers.lines().map(line => line.masked)
    for (const text of includedTexts) {
        for (const line of helpers.linesForText(text)) maskedLines.push(line.masked)
    }

    const items = [...collectCLikeDeclaredNames(maskedLines, config)]

    const includedNames = new Set(helpers.includes().map(name => String(name).toLowerCase()))
    for (const text of includedTexts) {
        for (const match of text.matchAll(/#\s*include\s*[<"]([^>"]+)[>"]/g)) {
            includedNames.add(match[1].toLowerCase())
        }
    }
    for (const includeName of includedNames) {
        const headerFunctions = config.headerFunctions[includeName.split('/').pop()]
        if (headerFunctions) items.push(...headerFunctions)
    }

    items.push(...config.keywords, ...config.types, ...config.constants)
    return [...new Set(items)]
}

const cDiagnosticConfig = { keywords: cKeywords, types: cTypes, constants: cConstants, functions: cFunctions, headerFunctions: cHeaderFunctions, isCpp: false }

DumbSyntax.registerLanguage({
    id: 'c',
    extensions: ['c', 'h'],
    icon: { glyph: '\uE61E' },
    createState: createCState,
    tokenize: tokenizeCLine,
    breadcrumb: (doc, pos) => DumbSyntax.findBraceFunctionAtCaret(doc, pos, { createState: createCState, tokenize: tokenizeCLine }, {
        controlKeywords: ['if', 'else', 'for', 'while', 'switch', 'catch', 'do', 'try', 'finally']
    }),
    diagnostics: (doc, helpers) => findCLikeErrors(doc, helpers, cDiagnosticConfig),
    completions: (doc, pos, prefix, helpers) => collectCLikeCompletions(helpers, cDiagnosticConfig),
    indent: {
        unit: '\t',
        increaseAfter: (line) => line.trimEnd().endsWith('{'),
        closers: '}'
    }
})
