const names = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

function leadingNumber(name: string) {
  return name.trim().match(/^\d+(?=$|[\s.\-–—):])/u)?.[0];
}

export function compareWalletNames(a: string, b: string) {
  const first = leadingNumber(a);
  const second = leadingNumber(b);
  if (first && second)
    return Number(first) - Number(second) || names.compare(a, b);
  if (first || second) return first ? -1 : 1;
  return names.compare(a, b);
}
