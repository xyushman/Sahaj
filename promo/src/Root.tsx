import { Composition } from "remotion";
import { SahajPromo } from "./SahajPromo";
import { FILM } from "./theme";

export function RemotionRoot() {
  return (
    <Composition
      id="SahajPromo"
      component={SahajPromo}
      durationInFrames={FILM.durationInFrames}
      fps={FILM.fps}
      width={FILM.width}
      height={FILM.height}
    />
  );
}
