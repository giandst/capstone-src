import { Button } from "@capstone-src/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@capstone-src/ui/components/dropdown-menu";
import { Skeleton } from "@capstone-src/ui/components/skeleton";
import { Link, useNavigate } from "@tanstack/react-router";

import { authClient } from "@/lib/auth-client";
import { useRol } from "@/lib/rol";
import { queryClient } from "@/utils/trpc";

import { ROLES_ETIQUETA } from "./mpd";

export default function UserMenu() {
	const navigate = useNavigate();
	const { data: session, isPending } = authClient.useSession();
	const { rol } = useRol();

	if (isPending) {
		return <Skeleton className="h-9 w-24" />;
	}

	if (!session) {
		return (
			<Link to="/login">
				<Button variant="outline">Ingresar</Button>
			</Link>
		);
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
				{session.user.name}
			</DropdownMenuTrigger>
			<DropdownMenuContent className="bg-card">
				<DropdownMenuGroup>
					<DropdownMenuLabel className="font-normal">
						<div className="font-medium text-[0.9375rem]">
							{session.user.name}
						</div>
						<div className="text-muted-foreground text-xs">
							{rol ? ROLES_ETIQUETA[rol] : session.user.email}
						</div>
					</DropdownMenuLabel>
					<DropdownMenuSeparator />
					<DropdownMenuItem
						variant="destructive"
						onClick={() => {
							authClient.signOut({
								fetchOptions: {
									onSuccess: () => {
										// Lo cacheado es de la sesión que termina: su rol, su cola
										// y sus cifras. Dejarlo sería mostrárselo al siguiente.
										// remove y no reset: reset revalida, y las consultas de
										// esta pantalla responderían 401 con la sesión ya cerrada.
										queryClient.removeQueries();
										navigate({ to: "/login" });
									},
								},
							});
						}}
					>
						Cerrar sesión
					</DropdownMenuItem>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
