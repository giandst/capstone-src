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
	// El paquete no carga los tipos de cliente de Vite, de modo que import.meta.env
	// hay que declararlo aquí en lugar de silenciarlo con `any`.
	runtimeEnv: (
		import.meta as ImportMeta & { env: Record<string, string | undefined> }
	).env,
	emptyStringAsUndefined: true,
});
