export function formatList(items: string[], limit = Infinity) {
  if (items.length <= 1) {
    return items.join('');
  }
  if (items.length > limit + 1) {
    return `${items.slice(0, limit).join(', ')} and ${items.length - limit} more`;
  }
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}
