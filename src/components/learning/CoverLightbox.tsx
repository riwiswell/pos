import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function CoverLightbox({
  src,
  alt,
  title,
  fallbackSrc,
  triggerClassName = "block h-full w-full min-h-0 min-w-0 overflow-hidden cursor-zoom-in",
  imageClassName = "h-full w-full object-cover",
}: {
  src: string;
  alt: string;
  title: string;
  fallbackSrc?: string;
  triggerClassName?: string;
  imageClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [imageSrc, setImageSrc] = useState(src);
  useEffect(() => setImageSrc(src), [src]);
  const useFallback = () => {
    if (fallbackSrc && imageSrc !== fallbackSrc) setImageSrc(fallbackSrc);
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <button
        type="button"
        className={"block h-full w-full min-h-0 min-w-0 overflow-hidden " + triggerClassName}
        aria-label={"Ver portada ampliada: " + title}
        title="Ver imagen ampliada"
        onClick={() => setOpen(true)}
      >
        <img
          src={imageSrc}
          alt={alt}
          loading="eager"
          decoding="async"
          onError={useFallback}
          className={"block h-full w-full min-h-0 min-w-0 max-h-full max-w-full " + imageClassName}
          style={{
            display: "block",
            width: "100%",
            height: "100%",
            minWidth: 0,
            minHeight: 0,
            maxWidth: "100%",
            maxHeight: "100%",
            objectFit: imageClassName.split(/\s+/).includes("object-contain") ? "contain" : "cover",
            objectPosition: "center",
          }}
        />
      </button>
      <DialogContent className="flex max-h-[94vh] w-[min(96vw,1000px)] max-w-[96vw] flex-col items-center justify-center gap-2 border-0 bg-black/95 p-3 text-white shadow-2xl sm:rounded-2xl">
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">Imagen ampliada. Pulsa Escape o el botón cerrar para volver a la ficha.</DialogDescription>
        <img
          src={imageSrc}
          alt={alt}
          className="max-h-[84vh] max-w-full rounded-lg object-contain"
          decoding="async"
          onError={useFallback}
        />
        <p className="max-w-full truncate px-8 text-center text-xs text-white/80">{title}</p>
      </DialogContent>
    </Dialog>
  );
}
