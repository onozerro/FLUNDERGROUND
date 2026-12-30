import presetUrl from "../../ONEJAE.flmrack?url";
import { readFlm } from "./flm";

export async function loadDefaultRack() {
  const response = await fetch(presetUrl);
  if (!response.ok) throw new Error(`Не удалось загрузить ONEJAE.flmrack: ${response.status}`);
  const result = readFlm(await response.arrayBuffer());
  if (result.kind !== "rack") throw new Error("ONEJAE.flmrack не является пресетом эффектов");
  return result.modules;
}
