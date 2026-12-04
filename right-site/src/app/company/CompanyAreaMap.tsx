import Image from "next/image";
import styles from "./company-map.module.css";

export function CompanyAreaMap() {
  return (
    <figure className={styles.map}>
      <Image
        src="/city-2027/media/company-area.svg"
        width={340}
        height={248}
        alt="あま市と名古屋市の位置と、事務所のある名古屋市西区を示す地図"
        unoptimized
      />
      <figcaption>
        <p className={styles.mapCaption}>主な相談エリアは、あま市・名古屋市です。</p>
        <p className={styles.wardKey}>事務所がある区　名古屋市西区</p>
        <p className={styles.source}>
          地図は<a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html">国土交通省「国土数値情報（行政区域）」</a>
          2026年版を加工。<a href="https://creativecommons.org/licenses/by/4.0/deed.ja" rel="license">CC BY 4.0</a>
        </p>
      </figcaption>
    </figure>
  );
}
