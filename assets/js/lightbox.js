// PhotoSwipe v5 によるギャラリーのライトボックス
// [data-gallery] ごとに独立した lightbox を作る(ギャラリーをまたいで次へ進まない)。
import PhotoSwipeLightbox from '../vendor/photoswipe/5.4.4/photoswipe-lightbox.esm.js';
import PhotoSwipe from '../vendor/photoswipe/5.4.4/photoswipe.esm.js';

document.querySelectorAll('[data-gallery]').forEach((gallery) => {
  const lightbox = new PhotoSwipeLightbox({
    gallery,
    children: 'a',
    pswpModule: PhotoSwipe,
    bgOpacity: 1, // v4 の既定値に合わせる(v5 の既定は 0.8)
  });

  // キャプション: 元の <figcaption> の文字列を表示する
  // https://photoswipe.com/caption/
  lightbox.on('uiRegister', () => {
    lightbox.pswp.ui.registerElement({
      name: 'custom-caption',
      order: 9,
      isButton: false,
      appendTo: 'root',
      html: '',
      onInit: (el, pswp) => {
        pswp.on('change', () => {
          const link = pswp.currSlide.data.element;
          const figcaption = link && link.closest('figure')?.querySelector('figcaption');
          const text = figcaption ? figcaption.textContent.trim() : '';
          el.textContent = text;
          el.hidden = text === '';
        });
      },
    });
  });

  lightbox.init();
});
