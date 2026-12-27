// Arama kutusundaki hesap makinesi. eval kullanmaz; anlamadığı metinde null döner.
export function calculate(text) {
  const src = text.replace(/\s+/g, '').replace(/,/g, '.').replace(/[×x]/g, '*').replace(/÷/g, '/');
  if (!/^[\d.+\-*/()%]+$/.test(src) || !/\d.*[+\-*/%]/.test(src)) return null;
  let i = 0;

  function atom() {
    if (src[i] === '-') { i += 1; return -atom(); }
    let value;
    if (src[i] === '(') {
      i += 1;
      value = sum();
      if (src[i] !== ')') throw new SyntaxError();
      i += 1;
    } else {
      const number = /^(\d+\.?\d*|\.\d+)/.exec(src.slice(i))?.[0];
      if (!number) throw new SyntaxError();
      i += number.length;
      value = Number(number);
    }
    while (src[i] === '%') { i += 1; value /= 100; }
    return value;
  }
  function product() {
    let value = atom();
    while (src[i] === '*' || src[i] === '/') value = src[i++] === '*' ? value * atom() : value / atom();
    return value;
  }
  function sum() {
    let value = product();
    while (src[i] === '+' || src[i] === '-') value = src[i++] === '+' ? value + product() : value - product();
    return value;
  }

  try {
    const value = sum();
    return i === src.length && Number.isFinite(value) ? Number(value.toPrecision(12)) : null;
  } catch {
    return null;
  }
}
