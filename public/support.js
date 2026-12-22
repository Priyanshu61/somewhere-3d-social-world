const dialog = document.getElementById('supportDialog');
const address = document.getElementById('supportId');
const copy = document.getElementById('supportCopy');
const note = document.getElementById('supportNote');
const instructions = note.textContent;
// The only recipient is the one shipped with the site. Room and invite data
// must never supply a payment address.
const recipient = new URL(document.getElementById('supportPay').href).searchParams.get('pa');
let reset;

function resetCopy() {
  clearTimeout(reset);
  copy.textContent = 'Copy';
  note.textContent = instructions;
}

export function openSupport() {
  if (dialog.open) return;
  address.value = recipient;
  resetCopy();
  dialog.showModal();
  dialog.scrollTop = 0;
}

for (const button of document.querySelectorAll('[data-support]')) {
  button.addEventListener('click',openSupport);
}
document.getElementById('supportClose').onclick = () => dialog.close();
dialog.addEventListener('keydown',event => event.stopPropagation());
dialog.addEventListener('click',event => {
  if (event.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
});
address.onclick = () => address.select();
copy.onclick = async () => {
  resetCopy();
  try {
    await navigator.clipboard.writeText(recipient);
    if (!dialog.open) return;
    copy.textContent = 'Copied';
    note.textContent = 'UPI ID copied. Paste it into your UPI app and check the recipient.';
    reset = setTimeout(resetCopy,4000);
  } catch {
    if (!dialog.open) return;
    address.focus();
    address.select();
    note.textContent = 'UPI ID selected. Use your device’s Copy command.';
  }
};
