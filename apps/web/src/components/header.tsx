import { Link } from "@tanstack/react-router";

import { useRol } from "@/lib/rol";

import { LogoConNombre } from "./logo";
import { ModeToggle } from "./mode-toggle";
import { RolTag } from "./mpd";
import UserMenu from "./user-menu";

export default function Header() {
	const { rol, isEncargado } = useRol();

	// El auditor y el comite no ingieren archivos ni autoran controles: no se les
	// ofrece la ruta. El servidor ademas la rechaza.
	const links = [
		{ to: "/dashboard", label: "Panel" },
		{ to: "/alertas", label: "Alertas" },
		{ to: "/efectividad", label: "Efectividad" },
		...(isEncargado
			? ([
					{ to: "/controles", label: "Controles" },
					{ to: "/ingesta", label: "Ingesta" },
				] as const)
			: []),
	] as const;

	return (
		// Pegado arriba con fondo translúcido: en una cola larga el encabezado tiene
		// que seguir disponible sin volver al inicio de la página.
		<header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur">
			<div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
				<Link to="/dashboard" className="shrink-0">
					<LogoConNombre compacto />
				</Link>

				<nav className="flex flex-1 flex-wrap gap-1 text-sm">
					{links.map(({ to, label }) => (
						<Link
							key={to}
							to={to}
							// La ruta activa se marca: el estado lo da el router y no una
							// clase escrita a mano.
							activeProps={{
								className: "bg-primary/10 text-primary font-medium",
							}}
							className="rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
						>
							{label}
						</Link>
					))}
				</nav>

				<div className="flex shrink-0 items-center gap-2">
					{rol && <RolTag rol={rol} />}
					<ModeToggle />
					<UserMenu />
				</div>
			</div>
		</header>
	);
}
