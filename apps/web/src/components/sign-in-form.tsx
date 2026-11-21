import { Button } from "@capstone-src/ui/components/button";
import { Input } from "@capstone-src/ui/components/input";
import { Label } from "@capstone-src/ui/components/label";
import { useForm } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import z from "zod";

import { authClient } from "@/lib/auth-client";
import Loader from "./loader";
import { Logo } from "./logo";

export default function SignInForm({
	onSwitchToSignUp,
}: {
	onSwitchToSignUp: () => void;
}) {
	const navigate = useNavigate({
		from: "/",
	});
	const { isPending } = authClient.useSession();
	const [signingIn, setSigningIn] = useState(false);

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
						navigate({
							to: "/dashboard",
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

	if (isPending) {
		return <Loader />;
	}

	return (
		<div className="mx-auto mt-12 w-full max-w-md px-6">
			<div className="mb-6 flex flex-col items-center gap-3 text-center">
				<Logo className="h-14 w-14 text-primary" />
				<div>
					<h1 className="font-semibold text-2xl">Plataforma MPD</h1>
					<p className="text-muted-foreground text-sm">
						Apoyo al Modelo de Prevención del Delito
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

			<div className="mt-4 rounded-xl border bg-card p-4">
				<Button
					type="button"
					variant="outline"
					className="w-full"
					disabled={signingIn}
					onClick={async () => {
						setSigningIn(true);
						await authClient.signIn.email(
							{ email: "a@a.cl", password: "demo1234" },
							{
								onSuccess: () => navigate({ to: "/alertas" }),
								onError: (error) => {
									setSigningIn(false);
									toast.error(error.error.message || error.error.statusText);
								},
							},
						);
					}}
				>
					{signingIn ? "Ingresando…" : "Entrar a la demostración"}
				</Button>
				<p className="mt-2 text-center text-muted-foreground text-xs">
					Acceso directo con el usuario de demostración.
				</p>
			</div>

			<div className="mt-4 text-center">
				<Button
					variant="link"
					onClick={onSwitchToSignUp}
					className="text-indigo-600 hover:text-indigo-800"
				>
					Need an account? Sign Up
				</Button>
			</div>
		</div>
	);
}
