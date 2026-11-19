import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
	clientPrefix: "VITE_",
	client: {
		// Una URL absoluta apunta a un servidor distinto; una ruta que empieza en "/"
		// significa mismo origen, que es lo que usa el despliegue portable donde un solo
		// proceso sirve la API y la web. getServerUrl() ya resuelve ambos casos.
		VITE_SERVER_URL: z.union([z.url(), z.string().regex(/^\//)]),
	},
	runtimeEnv: (import.meta as any).env,
	emptyStringAsUndefined: true,
});
