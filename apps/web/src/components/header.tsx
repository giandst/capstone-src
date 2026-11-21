import { Link } from "@tanstack/react-router";
import { useRol } from "@/lib/rol";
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
		<div>
			<div className="flex flex-row items-center justify-between px-2 py-1">
				<nav className="flex gap-4 text-lg">
					{links.map(({ to, label }) => {
						return (
							<Link key={to} to={to}>
								{label}
							</Link>
						);
					})}
				</nav>
				<div className="flex items-center gap-2">
					{rol && <RolTag rol={rol} />}
					<ModeToggle />
					<UserMenu />
				</div>
			</div>
			<hr />
		</div>
	);
}
