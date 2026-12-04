// Puts together the addresses of src/components/Email.astro.
const decode = (value: string): string => {
  const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  return [...new TextDecoder().decode(bytes)].reverse().join('');
};

for (const element of document.querySelectorAll<HTMLElement>('.email[data-u][data-d]')) {
  const address = `${decode(element.dataset.u ?? '')}@${decode(element.dataset.d ?? '')}`;
  const link = document.createElement('a');
  link.href = `mailto:${address}`;
  link.textContent = address;
  element.replaceChildren(link);
}
