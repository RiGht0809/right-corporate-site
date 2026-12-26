import type { EditorialFigureSpec } from "@/lib/blog/editorial-figure";
import styles from "./EditorialFigure.module.css";

const colors = {
  ink: "#17162d",
  paper: "#f4f0df",
  focus: "#dfff35",
  none: "none",
} as const;

type EditorialFigureProps = {
  figure: EditorialFigureSpec;
  thumbnail?: boolean;
  thumbnailLabels?: boolean;
};

export function EditorialFigure({ figure, thumbnail = false, thumbnailLabels = false }: EditorialFigureProps) {
  return (
    <figure
      className={thumbnail ? styles.thumbnail : styles.figure}
      data-editorial-figure={thumbnail ? "thumbnail" : "body"}
    >
      <svg
        className={styles.drawing}
        viewBox="0 0 320 180"
        width="320"
        height="180"
        role="img"
        aria-label={figure.alt}
        focusable="false"
      >
        <title>{figure.alt}</title>
        <rect width="320" height="180" fill={colors.paper} />
        <g stroke={colors.ink} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {figure.paths.map((path, index) => (
            <path
              key={index}
              d={path.d}
              fill={colors[path.fill ?? "none"]}
              strokeDasharray={path.dashed ? "4 4" : undefined}
            />
          ))}
        </g>
        {(!thumbnail || thumbnailLabels) && (
          <g
            fill={colors.ink}
            stroke={colors.paper}
            strokeWidth="2.5"
            strokeLinejoin="round"
            paintOrder="stroke"
            fontSize="12"
            fontWeight="600"
          >
            {figure.labels.map((label, index) => (
              <text key={index} x={label.x} y={label.y}>{label.text}</text>
            ))}
          </g>
        )}
      </svg>
      {!thumbnail && <figcaption className={styles.caption}>{figure.caption}</figcaption>}
    </figure>
  );
}
