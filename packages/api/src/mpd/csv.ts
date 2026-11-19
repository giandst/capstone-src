/** Minimal CSV reader: quoted fields, escaped quotes, CRLF. No dependency needed for
 *  the one shape this iteration ingests. */
export function parseCsv(texto: string): Array<Record<string, string>> {
	const filas: string[][] = [];
	let fila: string[] = [];
	let celda = "";
	let enComillas = false;

	for (let i = 0; i < texto.length; i++) {
		const c = texto[i];

		if (enComillas) {
			if (c === '"') {
				if (texto[i + 1] === '"') {
					celda += '"';
					i++;
				} else {
					enComillas = false;
				}
			} else {
				celda += c;
			}
			continue;
		}

		if (c === '"') {
			enComillas = true;
		} else if (c === ",") {
			fila.push(celda);
			celda = "";
		} else if (c === "\n" || c === "\r") {
			if (c === "\r" && texto[i + 1] === "\n") i++;
			fila.push(celda);
			filas.push(fila);
			fila = [];
			celda = "";
		} else {
			celda += c;
		}
	}

	if (celda.length > 0 || fila.length > 0) {
		fila.push(celda);
		filas.push(fila);
	}

	const noVacias = filas.filter((f) => f.some((v) => v.trim().length > 0));
	const primera = noVacias[0];
	if (!primera) return [];

	const cabeceras = primera.map((h) => h.trim());
	return noVacias
		.slice(1)
		.map((f) =>
			Object.fromEntries(cabeceras.map((h, i) => [h, (f[i] ?? "").trim()])),
		);
}
