// La búsqueda corre aparte para que la página no se trabe
import { crearContexto } from '../nucleo/contrato.js';
import { buscarMejor, planificar } from '../nucleo/optimizador.js';

onmessage = ({ data: { id, tarea, items, datos, objetivo } }) => {
  try {
    const ctx = crearContexto(datos);
    const res = tarea === 'plan' ? planificar(items, ctx, objetivo, (n) => postMessage({ id, avance: n })) : buscarMejor(items, ctx, objetivo);
    postMessage({ id, res });
  } catch (e) { postMessage({ id, error: e.message }); }
};
