"use client";

export default function Logo() {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="https://www.hashfor.com/hashfor-Brand-logo.png" alt="" onError={(e) => (e.currentTarget.style.display = "none")} />;
}
