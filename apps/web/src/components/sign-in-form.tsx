import { Button } from "@capstone-src/ui/components/button";
import { Input } from "@capstone-src/ui/components/input";
import { Label } from "@capstone-src/ui/components/label";
import { useForm } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import z from "zod";

import { authClient } from "@/lib/auth-client";
import { queryClient } from "@/utils/trpc";
import Loader from "./loader";
import { Logo } from "./logo";

/**
 * Los tres perfiles de la demostración.
 *
 * Tres botones en vez de uno: la separación de funciones es parte de lo que el
 * sistema hace, de modo que conviene que se vea antes de entrar y no sólo
 * después. Entrar como cada uno es un clic.
 */
const PERFILES_DEMO = [
	{
		correo: "a@a.cl",
		nombre: "Daniela Fuentes Carrasco",
		cargo: "Encargada de cumplimiento",
		destino: "/alertas",
	},
	{
		correo: "b@b.cl",
		nombre: "Rodrigo Aravena Soto",
		cargo: "Comité de ética",
		destino: "/alertas",
	},
	{
		correo: "c@c.cl",
		nombre: "Claudia Mellado Rivas",
		cargo: "Auditoría externa",
		// El auditor entra al panel de efectividad: es la pantalla escrita para él.
		destino: "/efectividad",
	},
] as const;

export default function SignInForm() {
	const navigate = useNavigate({
		from: "/",
	});
	const { isPending } = authClient.useSession();
	const [signingIn, setSigningIn] = useState<string | null>(null);

	const form = useForm({
		defaultValues: {
			email: "",
			password: "",
		},
		onSubmit: async ({ value }) => {
			await authClient.signIn.email(
				{
					email: value.email,
					password: value.password,
				},
				{
					onSuccess: () => {
						// La sesión cambió: todo lo cacheado pertenece al usuario anterior,
						// incluido su rol. resetQueries y no clear, porque clear desprende los
						// observadores ya montados: el encabezado se queda con la consulta que
						// borró y no vuelve a pedir el rol hasta que se recarga la página.
						queryClient.resetQueries();
						navigate({
							to: "/alertas",
						});
						toast.success("Sesión iniciada");
					},
					onError: (error) => {
						toast.error(error.error.message || error.error.statusText);
					},
				},
			);
		},
		validators: {
			onSubmit: z.object({
				email: z.email("Correo electrónico inválido"),
				password: z
					.string()
					.min(8, "La contraseña debe tener al menos 8 caracteres"),
			}),
		},
	});

	async function entrarComo(perfil: (typeof PERFILES_DEMO)[number]) {
		setSigningIn(perfil.correo);
		await authClient.signIn.email(
			{ email: perfil.correo, password: "demo1234" },
			{
				onSuccess: () => {
					// Igual que arriba: resetQueries conserva los observadores montados.
					// Con clear, el encabezado entraba sin navegación hasta recargar.
					queryClient.resetQueries();
					navigate({ to: perfil.destino });
				},
				onError: (error) => {
					setSigningIn(null);
					toast.error(error.error.message || error.error.statusText);
				},
			},
		);
	}

	if (isPending) {
		return <Loader />;
	}

	return (
		<div className="mx-auto mt-12 w-full max-w-md px-6">
			<div className="mb-6 flex flex-col items-center gap-3 text-center">
				<Logo className="h-16 w-16" />
				<div>
					<h1 className="font-semibold text-2xl tracking-tight">Praxi</h1>
					<p className="text-muted-foreground text-sm">
						Gestión del Modelo de Prevención del Delito
					</p>
				</div>
			</div>

			<div className="rounded-xl border bg-card p-6 shadow-sm">
				<form
					onSubmit={(e) => {
						e.preventDefault();
						e.stopPropagation();
						form.handleSubmit();
					}}
					className="space-y-4"
				>
					<div>
						<form.Field name="email">
							{(field) => (
								<div className="space-y-2">
									<Label htmlFor={field.name}>Correo electrónico</Label>
									<Input
										id={field.name}
										name={field.name}
										type="email"
										value={field.state.value}
										onBlur={field.handleBlur}
										onChange={(e) => field.handleChange(e.target.value)}
									/>
									{field.state.meta.errors.map((error) => (
										<p key={error?.message} className="text-red-500">
											{error?.message}
										</p>
									))}
								</div>
							)}
						</form.Field>
					</div>

					<div>
						<form.Field name="password">
							{(field) => (
								<div className="space-y-2">
									<Label htmlFor={field.name}>Contraseña</Label>
									<Input
										id={field.name}
										name={field.name}
										type="password"
										value={field.state.value}
										onBlur={field.handleBlur}
										onChange={(e) => field.handleChange(e.target.value)}
									/>
									{field.state.meta.errors.map((error) => (
										<p key={error?.message} className="text-red-500">
											{error?.message}
										</p>
									))}
								</div>
							)}
						</form.Field>
					</div>

					<form.Subscribe
						selector={(state) => ({
							canSubmit: state.canSubmit,
							isSubmitting: state.isSubmitting,
						})}
					>
						{({ canSubmit, isSubmitting }) => (
							<Button
								type="submit"
								className="w-full"
								disabled={!canSubmit || isSubmitting}
							>
								{isSubmitting ? "Ingresando…" : "Ingresar"}
							</Button>
						)}
					</form.Subscribe>
				</form>
			</div>

			<div className="mt-5 space-y-2">
				<p className="text-center text-muted-foreground text-xs">
					Acceso de demostración
				</p>
				<div className="grid gap-2">
					{PERFILES_DEMO.map((perfil) => (
						<Button
							key={perfil.correo}
							type="button"
							variant="outline"
							className="h-auto w-full justify-start px-3 py-2"
							disabled={Boolean(signingIn)}
							onClick={() => entrarComo(perfil)}
						>
							<span className="flex flex-col items-start gap-0.5 text-left">
								<span className="font-medium text-sm">
									{signingIn === perfil.correo ? "Ingresando…" : perfil.nombre}
								</span>
								<span className="font-normal text-muted-foreground text-xs">
									{perfil.cargo}
								</span>
							</span>
						</Button>
					))}
				</div>
			</div>
		</div>
	);
}
