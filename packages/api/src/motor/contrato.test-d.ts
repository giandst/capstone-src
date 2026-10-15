// Type-level test: the scorer contract is enforced by the compiler, not by convention.
import type { ResultadoPuntuacion } from "./tipos";

// @ts-expect-error a bare number cannot satisfy the scorer contract
export const bareNumber: ResultadoPuntuacion = 0.85;

// @ts-expect-error score + breakdown without the brand cannot satisfy it either
export const sinMarca: ResultadoPuntuacion = {
	score: 0.85,
	banda: "alta",
	breakdown: [],
	superaUmbral: true,
};

// @ts-expect-error a score with no breakdown is the exact failure mode being prevented
export const sinBreakdown: ResultadoPuntuacion = { score: 0.85 };
