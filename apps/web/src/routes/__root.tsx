import { Toaster } from "@capstone-src/ui/components/sonner";
import type { QueryClient } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import {
	createRootRouteWithContext,
	HeadContent,
	Outlet,
} from "@tanstack/react-router";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";

import Header from "@/components/header";
import { ThemeProvider } from "@/components/theme-provider";
import type { trpc } from "@/utils/trpc";

import "../index.css";

export interface RouterAppContext {
	trpc: typeof trpc;
	queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterAppContext>()({
	component: RootComponent,
	head: () => ({
		meta: [
			{
				title: "Praxi",
			},
			{
				name: "description",
				content: "Praxi — gestión del Modelo de Prevención del Delito",
			},
		],
		links: [
			{
				rel: "icon",
				href: "/favicon.svg",
				type: "image/svg+xml",
			},
		],
	}),
});

function RootComponent() {
	return (
		<>
			<HeadContent />
			<ThemeProvider
				attribute="class"
				defaultTheme="light"
				disableTransitionOnChange
				storageKey="vite-ui-theme"
			>
				<div className="grid min-h-svh grid-rows-[auto_1fr_auto]">
					<Header />
					<main>
						<Outlet />
					</main>
					<footer className="border-t px-4 py-3">
						<div className="mx-auto flex max-w-6xl items-center justify-between gap-2 text-muted-foreground text-xs">
							<span>Praxi</span>
							<span>Ley 20.393 · Ley 21.595</span>
						</div>
					</footer>
				</div>
				<Toaster richColors />
			</ThemeProvider>
			{/* Los paneles de desarrollo flotan sobre la interfaz: fuera de
			    desarrollo son ruido, y en una demostración son una distracción. */}
			{import.meta.env.DEV && (
				<>
					<TanStackRouterDevtools position="bottom-left" />
					<ReactQueryDevtools position="bottom" buttonPosition="bottom-right" />
				</>
			)}
		</>
	);
}
