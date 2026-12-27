// Yoklama hızı. Kartlar saatle aynı anda okunur ki ekran saniyede bir kez uyansın; oyun sırasında seyrekleşir.
let slow = false;

export function setSlow(on) {
  slow = on;
}

// Dönüş: durdurma işlevi.
export function every(ms, fn, slowMs = ms * 2) {
  let id = 0;
  const next = () => {
    const step = slow ? slowMs : ms;
    id = setTimeout(() => {
      next();
      fn();
    }, step - (Date.now() % step) + 14);
  };
  next();
  return () => clearTimeout(id);
}
