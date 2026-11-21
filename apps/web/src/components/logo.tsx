/**
 * Marca de la plataforma.
 *
 * Un escudo con tres bandas: las tres capas del motor —eventos, señales,
 * controles— y a la vez la forma convencional de lo que protege. El punto alto
 * es la alerta que el modelo levanta.
 *
 * SVG en línea y no un archivo: escala sin pixelarse, hereda el color del tema y
 * no agrega una petición al cargar.
 */
export function Logo({ className = "h-7 w-7" }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 32 32"
			className={className}
			role="img"
			aria-label="Plataforma MPD"
			fill="none"
		>
			<title>Plataforma MPD</title>
			{/* El escudo */}
			<path
				d="M16 2.5 28 6.2v10.1c0 6.6-4.7 11.6-12 13.2-7.3-1.6-12-6.6-12-13.2V6.2L16 2.5Z"
				fill="currentColor"
				opacity="0.1"
			/>
			<path
				d="M16 2.5 28 6.2v10.1c0 6.6-4.7 11.6-12 13.2-7.3-1.6-12-6.6-12-13.2V6.2L16 2.5Z"
				stroke="currentColor"
				strokeWidth="1.8"
				strokeLinejoin="round"
			/>
			{/* Las tres capas: eventos, señales, controles */}
			<path
				d="M9.5 12.5h13M9.5 16.5h13M9.5 20.5h13"
				stroke="currentColor"
				strokeWidth="1.5"
				strokeLinecap="round"
				opacity="0.45"
			/>
			{/* La alerta que el modelo levanta */}
			<circle cx="16" cy="16.5" r="2.6" fill="currentColor" />
		</svg>
	);
}

/** Marca con el nombre, para el encabezado y la pantalla de ingreso. */
export function LogoConNombre({ compacto = false }: { compacto?: boolean }) {
	return (
		<div className="flex items-center gap-2.5">
			<Logo
				className={compacto ? "h-6 w-6 text-primary" : "h-9 w-9 text-primary"}
			/>
			<div className="leading-tight">
				<div className={compacto ? "font-semibold text-sm" : "font-semibold"}>
					Plataforma MPD
				</div>
				{!compacto && (
					<div className="text-muted-foreground text-xs">
						Modelo de Prevención del Delito
					</div>
				)}
			</div>
		</div>
	);
}
