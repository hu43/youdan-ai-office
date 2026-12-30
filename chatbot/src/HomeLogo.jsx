import React from "react";
import "./home-logo.css";

export default function HomeLogo() {
  return (
    <div className="home-logo" aria-hidden="true">
      <img
        className="home-logo-glyph"
        src="/images/loopforge-logo.png"
        alt=""
        width="64"
        height="64"
      />
    </div>
  );
}
