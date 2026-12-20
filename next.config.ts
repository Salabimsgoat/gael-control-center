import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["discord.js"],
  async headers() {
    const base = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ];
    return [
      // A raiz é o Gael Hub Music dentro da Activity: precisa poder
      // ser embutida no iframe do Discord.
      { source: "/", headers: base },
      {
        source: "/:path+",
        headers: [...base, { key: "X-Frame-Options", value: "DENY" }],
      },
    ];
  },
};
export default config;
