const LEADING_DECIMAL_AMOUNT = /(^|[^\dA-Za-z_])([€$£]?\s*)[.,](\d{1,2})(?=$|[^\dA-Za-z_])/g
const DECIMAL_COMMA_AMOUNT = /(\d+),(\d{1,2})(?=$|[^\d])/g
const CENT_AMOUNT = /(^|[^\dA-Za-z_])(\d{1,4})\s*(c[eê]ntimos?|centavos?|cents?)\b/gi
const CURRENCY_AMOUNT = String.raw`(?:€\s*)?\d+(?:\.\d+)?(?:\s*(?:EUR|euros?))?`
const ARITHMETIC_AMOUNT = new RegExp(
  `${CURRENCY_AMOUNT}(?:\\s*(?:[+\\-*/×÷]|x)\\s*${CURRENCY_AMOUNT})+`,
  'gi',
)
const ARITHMETIC_TOKEN = /\d+(?:\.\d+)?|[+\-*/x×÷]/gi
const LETTER = /[A-Za-zÀ-ÖØ-öø-ÿ]/

function isDateLikeExpression(expression: string): boolean {
  const trimmed = expression.trim()
  const compactSlashDate = /^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?$/.test(trimmed) && !/\s/.test(trimmed)
  const fullDashDate = /^(?:\d{1,2}-\d{1,2}-\d{2,4}|\d{4}-\d{1,2}-\d{1,2})$/.test(trimmed)
  return compactSlashDate || fullDashDate
}

function evaluateArithmeticExpression(expression: string): number | null {
  const tokens = expression
    .replace(/€|EUR|euros?/gi, '')
    .match(ARITHMETIC_TOKEN)

  if (!tokens || tokens.length < 3 || tokens.length % 2 === 0) return null

  const values = [Number(tokens[0])]
  const additiveOperators: string[] = []

  if (!Number.isFinite(values[0])) return null

  for (let index = 1; index < tokens.length; index += 2) {
    const operator = tokens[index].toLowerCase()
    const value = Number(tokens[index + 1])

    if (!Number.isFinite(value)) return null

    if (operator === '*' || operator === 'x' || operator === '×') {
      values[values.length - 1] *= value
      continue
    }

    if (operator === '/' || operator === '÷') {
      if (value === 0) return null
      values[values.length - 1] /= value
      continue
    }

    additiveOperators.push(operator)
    values.push(value)
  }

  const total = additiveOperators.reduce((result, operator, index) => {
    return operator === '+' ? result + values[index + 1] : result - values[index + 1]
  }, values[0])
  const roundedTotal = Math.round((total + Number.EPSILON) * 100) / 100

  return Number.isFinite(roundedTotal) && roundedTotal > 0 ? roundedTotal : null
}

function normalizeArithmeticAmountText(input: string): string {
  return input.replace(ARITHMETIC_AMOUNT, (expression: string, offset: number, source: string) => {
    if (isDateLikeExpression(expression)) return expression

    const total = evaluateArithmeticExpression(expression)
    if (total === null) return expression

    const previousCharacter = source[offset - 1] ?? ''
    const nextCharacter = source[offset + expression.length] ?? ''
    const leadingSpace = LETTER.test(previousCharacter) ? ' ' : ''
    const trailingSpace = LETTER.test(nextCharacter) ? ' ' : ''

    return `${leadingSpace}${total.toFixed(2)} EUR${trailingSpace}`
  })
}

export function normalizeExpenseAmountText(input: string): string {
  const normalizedAmount = input
    .replace(LEADING_DECIMAL_AMOUNT, (_match, prefix: string, currency: string, cents: string) => {
      return `${prefix}${currency}0.${cents}`
    })
    .replace(DECIMAL_COMMA_AMOUNT, (_match, euros: string, cents: string) => {
      return `${euros}.${cents}`
    })
    .replace(CENT_AMOUNT, (_match, prefix: string, cents: string) => {
      return `${prefix}${(Number(cents) / 100).toFixed(2)} EUR`
    })

  return normalizeArithmeticAmountText(normalizedAmount)
}
