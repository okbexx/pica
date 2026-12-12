import { label, locale } from './action.js';

const en = locale === 'en';
const names = en ? ['Shore', 'Bay', 'Surf', 'Cape', 'Stone', 'Horizon'] : ['近岸', '浅湾', '白浪', '海岬', '岩纹', '远岸'];
const selected = new Set(JSON.parse(sessionStorage.getItem('selection') ?? '[0,2,5]'));
const grid = document.querySelector('section');
const submit = document.querySelector('#submit');
const count = document.querySelector('output');
document.documentElement.lang = locale;
document.title = document.querySelector('h1').textContent = en ? 'Coast Letters' : '海风来信';
document.querySelector('#edition').textContent = en ? 'Spring · 06' : '春日海岸 · 06';
submit.textContent = label;

function render() {
  for (const [i, photo] of [...grid.children].entries()) {
    photo.setAttribute('aria-pressed', String(selected.has(i)));
    photo.querySelector('b').textContent = selected.has(i) ? '♥' : '♡';
  }
  count.textContent = en ? `${selected.size} selected` : `已选 ${selected.size} 张`;
  const receipt = JSON.parse(sessionStorage.getItem('receipt') ?? 'null');
  if (receipt) count.textContent = (en ? 'Saved · ' : '已提交 · ') + receipt.join(en ? ', ' : '、');
  submit.disabled = !selected.size;
  sessionStorage.setItem('selection', JSON.stringify([...selected]));
}
for (const [i, name] of names.entries()) {
  const photo = document.createElement('button');
  photo.setAttribute('aria-label', name);
  const image = document.createElement('img');
  image.src = 'coast.webp';
  image.alt = '';
  image.style.left = `${-(i % 2) * 100}%`;
  image.style.top = `${-Math.floor(i / 2) * 100}%`;
  const title = document.createElement('span');
  title.textContent = name;
  photo.append(image, title, document.createElement('b'));
  photo.onclick = () => {
    sessionStorage.removeItem('receipt');
    if (selected.has(i)) selected.delete(i);
    else selected.add(i);
    render();
  };
  grid.append(photo);
}
submit.onclick = () => {
  const receipt = [...selected].map(i => names[i]);
  sessionStorage.setItem('receipt', JSON.stringify(receipt));
  render();
};
render();
