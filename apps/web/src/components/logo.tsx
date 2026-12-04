/**
 * Marca de Praxi.
 *
 * Una P cuya asta es una columna clásica: la institucionalidad que el Modelo de
 * Prevención del Delito sostiene, no un adorno. El punto naranja en el ojo de la
 * P es la alerta que el modelo levanta.
 *
 * SVG en línea y no un archivo: escala sin pixelarse y no agrega una petición al
 * cargar. Los colores son fijos a propósito —es una marca, no un icono de la
 * interfaz— de modo que no sigue al tema.
 */
const NAVY = "#1f3864";
const CREMA = "#f4f1eb";
const NARANJA = "#c55a11";
/** El estriado del fuste: sombra sobre la crema, no un corte hasta el fondo. */
const ESTRIA = "#acb3bd";

export function Logo({ className = "h-7 w-7" }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 338 338"
			className={className}
			role="img"
			aria-label="Praxi"
		>
			<title>Praxi</title>
			<rect width="338" height="338" rx="67" fill={NAVY} />
			{/* El asa de la P, trazada sobre su eje: el extremo izquierdo queda
			    debajo de la columna, que se dibuja después. */}
			<path
				d="M137 87.5H194a54.25 54.25 0 0 1 0 108.5H137"
				fill="none"
				stroke={CREMA}
				strokeWidth="29"
			/>
			<circle cx="200" cy="142" r="18" fill={NARANJA} />
			<g fill={CREMA}>
				{/* Capitel */}
				<rect x="82" y="62" width="71" height="12.5" />
				<rect x="91" y="74.5" width="54" height="13.5" />
				{/* Fuste */}
				<rect x="99" y="88" width="38" height="164" />
				{/* Basa */}
				<rect x="91" y="252" width="54" height="13" />
				<rect x="82" y="265" width="71" height="12.5" />
			</g>
			<path
				d="M110 95v151M120 95v151M129.5 95v151"
				stroke={ESTRIA}
				strokeWidth="4.5"
			/>
		</svg>
	);
}

/** Marca con el nombre, para el encabezado. */
export function LogoConNombre({ compacto = false }: { compacto?: boolean }) {
	return (
		<div className="flex items-center gap-2">
			<Logo className={compacto ? "h-6 w-6" : "h-8 w-8"} />
			<span
				className={
					compacto
						? "font-semibold text-base tracking-tight"
						: "font-semibold text-lg tracking-tight"
				}
			>
				Praxi
			</span>
		</div>
	);
}
