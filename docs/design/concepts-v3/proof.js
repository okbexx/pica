// 「小样」的六张相片和选片记录在所有场景中共用。
const selection = new Set([0, 2, 5]);
const sortedPicks = () => [...selection].sort();
let received = sortedPicks();
const filename = (n) => String(n + 1).padStart(3, '0');
function sampleMark() {
  return `<span class="sample-mark"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.12">${[0, 30, 60, 90, 120, 150].map((a) => `<ellipse cx="12" cy="12" rx="3.6" ry="11" transform="rotate(${a} 12 12)"/>`).join('')}</svg>小样</span>`;
}
function shot(n, pick = false) {
  return `<div class="photo s${n}" data-photo="${n}">${pick ? `<button class="heart" data-act="pick" aria-pressed="${selection.has(n)}" aria-label="选择第 ${n + 1} 张">${icon('Heart', 16, 1.9)}</button>` : ''}</div>`;
}
function sampleTop() {
  return `<div class="sample-bar">${sampleMark()}${control('Ellipsis', '相册信息', 'info', 18)}</div>`;
}
function album(style = '') {
  return `<article class="sample album ${style}">
    ${sampleTop()}
    <div class="album-head"><h3>海风来信</h3><span>摄影师 林禾 <em>/</em> 共 6 张照片</span></div>
    <div class="photos">${[0, 1, 2, 3, 4, 5].map((n) => shot(n, true)).join('')}</div>
    <div class="pickbar"><span>${icon('Heart', 16)}已选 <b data-count>${selection.size}</b> 张</span><button data-act="submit" class="sample-btn"><span class="before-txt">登录后提交</span><span class="after-txt">提交选片</span>${icon('ArrowUpRight', 15, 1.8)}</button></div>
  </article>`;
}
function canvasPage(n) {
  if (n === 2) return album('canvas-album before');
  const first = `<h3>新建相册</h3><div class="cover">${shot(2)}<button data-act="cover">${icon('Image', 12)}更换封面</button></div>
      <label>相册名称<input value="海风来信" maxlength="10" aria-label="相册名称"></label>
      <button data-act="photos" class="counter">${icon('Images', 14)}已导入 6 张照片<span class="grow"></span>${icon('Plus', 13)}</button>
      <button data-act="create" class="sample-btn">创建相册 ${icon('ArrowRight', 13)}</button>`;
  const share = `<div class="share-cover">${shot(1)}<h3>海风来信</h3></div>
      <div class="sample-field">分享地址<span>proof.example/s/sea${icon('Link2', 13)}</span></div>
      <button data-act="expiry" class="counter">${icon('Clock3', 13)}有效期<span class="grow"></span><span>7 天</span>${more(12)}</button>
      <button data-act="copy" class="sample-btn">${icon('Copy', 13)}复制链接</button>`;
  const inbox = `<h3>收件箱 <small>01</small></h3><div class="inbox-entry"><div class="row"><b>海风来信</b><time>14:32</time></div><span>访客 01 <em>·</em> 已选 <b class="received-count">${received.length}</b> 张</span>
      <div class="inbox-strip">${received
        .slice(0, 3)
        .map((n) => shot(n))
        .join('')}</div></div>
      <button data-act="files" class="counter">${icon('Files', 14)}<span class="file-ids">${received.map(filename).join('、')}</span><span class="grow"></span>${icon('Copy', 13)}</button>
      <button data-act="list" class="sample-btn">查看片单 ${icon('ArrowRight', 13)}</button>`;
  return `<article class="sample step p${n}">${sampleTop()}${[first, share, '', inbox][n]}</article>`;
}
