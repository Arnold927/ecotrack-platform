/** Runs before the app starts, so a hydration error that React raises while the page is still starting up is not missed. */
export const hydrationCatchScript = `window.__etHyd=[];window.addEventListener('error',function(e){var m=String(e.message||(e.error&&e.error.message)||'');if(/#418|#423|#425|hydrat/i.test(m))window.__etHyd.push(m)});`;
