// Se carga antes de pintar para que no parpadee el tema equivocado.
(() => {
  const CLAVE = 'marketa_tema', raiz = document.documentElement;
  const aplicar = (t) => { if (t === 'claro' || t === 'oscuro') raiz.dataset.tema = t; else delete raiz.dataset.tema; };
  const leer = () => { try { return localStorage.getItem(CLAVE) ?? 'sistema'; } catch { return 'sistema'; } };
  aplicar(leer());
  window.tema = { leer, poner(t) { try { localStorage.setItem(CLAVE, t); } catch { /* sin almacenamiento: solo esta visita */ } aplicar(t); } };
})();
