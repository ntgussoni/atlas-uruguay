# Revisión de comparaciones de Hechos

## Criterio

Antes de calcular un cruce, el panel Luna revisa por separado el método, la utilidad para la gestión y el interés para el público. Cada propuesta identifica quién usaría el dato, para qué decisión, qué patrón espera encontrar y qué no se podría concluir. Los revisores reciben las definiciones y la cobertura sin los coeficientes. Si una pregunta se modifica, vuelve al panel.

Las hipótesis por vista, los usos y las limitaciones vigentes están en [el plan de Hechos](../scripts/hechos.json). Una actualización de los datos conserva todas las comparaciones aprobadas, incluso si la asociación es débil, cambia de signo o no se puede calcular.

## Revisión del 23 de diciembre de 2026

El panel evaluó las 17 propuestas existentes sin recibir sus resultados. Es una revisión retrospectiva de esas propuestas. En una segunda ronda evaluó cuatro alternativas antes de calcularlas. Las decisiones se basan en el alcance de los datos y la utilidad del cruce.

| Decisión | Comparaciones | Motivo |
| --- | --- | --- |
| Conservar y precisar | `residuos`, `calles-drenaje` | Limpieza, Vialidad y Saneamiento pueden explorar si conviene coordinar inspecciones. No se identifican episodios ni tramos en común. |
| Conservar con finalidad informativa | `arrebatos-rapinas`, `hurtos-rapinas` | Gestión cuestionó su utilidad operativa. Método y edición identificaron una pregunta ciudadana concreta sobre las diferencias que puede ocultar un indicador conjunto. Se mantienen las series separadas. |
| Acotar a coincidencia barrial | `alumbrado-rapinas-noche`, `alumbrado-arrebatos-noche`, `alumbrado-motos-noche` | Permiten examinar si tendría sentido verificar ambos registros en los mismos barrios. Gestión condicionó el uso para motos a relevar recorridos y luz efectiva antes de intervenir. Ningún cruce estima riesgo ni efectos del alumbrado. |
| Incorporar solo como referencia | `alumbrado-rapinas`, `alumbrado-arrebatos`, `alumbrado-motos` | La cifra de todas las horas incluye la noche. El panel acordó mostrarla en la misma ficha, con idénticos barrios y período. No es una muestra independiente. |
| Retirar | `alumbrado-arbolado` | Los tres revisores coincidieron en que los avisos generales de alumbrado y los pedidos de extracción o por deterioro no identifican una obstrucción, tormenta ni intervención compartida. |
| Retirar | `residuos-hurtos`, `basurales-hurtos`, `mobiliario-rapinas` | Una correlación barrial entre registros heterogéneos no da una base para vincular limpieza o equipamiento con delitos. |
| Retirar | `omnibus-arrebatos`, `omnibus-rapinas`, `transporte-calles` | Edición contempló una revisión territorial. Prevaleció la objeción de método sobre la falta de una conexión entre cada aviso y un viaje, una parada o un tramo concreto. |
| Incorporar | `arbolado-caidas`, `contenedores-reparacion` | El panel identificó decisiones concretas sobre coordinación de inspecciones. Se distinguen las clases de aviso y se evita inferir que una falla anticipa otra. |
| Incorporar | `hurtos-vehiculos`, `comercios` | Las modalidades se analizan por separado para examinar qué se pierde al resumirlas en una sola tendencia. Una serie no sustituye a la otra. |

## Revisión del 25 de diciembre de 2026: veredas

La sección [Veredas](../scripts/hechos-veredas.json) describe cada fuente por separado. No calcula correlaciones. Tres subagentes de Claude, no de Luna, revisaron cuatro propuestas sin ver los resultados, uno por método, otro por utilidad y otro por edición. Los conteos ya se habían explorado antes de la revisión.

| Decisión | Propuesta | Motivo |
| --- | --- | --- |
| Conservar y poner primero | `plan` | Los tres coincidieron en que la búsqueda por padrón es lo más útil. Se quitó el estado que tenían en 2021 las veredas cercanas a los padrones, porque un propietario podría leerlo como el motivo por el que está en la lista. |
| Pasar a una tabla dentro de `plan` | Avenidas priorizadas | Edición propuso retirarla como ficha y gestión, sumarla a la primera o retirarla. La tabla muestra cuántas veredas se relevaron, no ordena las avenidas y aclara que las obras son por sectores. |
| Conservar y acotar | `accesibilidad` | Las cifras se refieren solo a las veredas completas relevadas. La ficha informa cuántas quedan fuera y define las cuatro condiciones. |
| Conservar con desacuerdo | `reclamos` | Gestión propuso retirarla o dejar una nota. Se conserva porque Nicolas la pidió y porque la Intendencia paga las roturas por raíces. Las dos categorías van separadas, con su nombre, en períodos de 12 meses completos. |
