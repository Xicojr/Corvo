import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: [
        "favicon.svg",
        "apple-touch-icon.png",
        "pwa-maskable-512x512.png",
        "shortcuts/shortcut-expense.png",
        "shortcuts/shortcut-agenda.png",
        "shortcuts/shortcut-milestones.png",
        "shortcuts/shortcut-jobs.png",
      ],
      manifest: {
        name: "Corvo — Mesa de Comando Pessoal",
        short_name: "Corvo",
        description:
          "Mesa de comando pessoal para finanças, investimentos, agenda, rotinas e carreira.",
        theme_color: "#070C12",
        background_color: "#070C12",
        display: "standalone",
        orientation: "portrait",
        lang: "pt-BR",
        start_url: "/",
        scope: "/",
        icons: [
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        shortcuts: [
          {
            name: "Lançar Gasto Rápido",
            short_name: "+ Gasto",
            description: "Registrar uma despesa ou receita imediatamente",
            url: "/?action=new-expense",
            icons: [
              {
                src: "/shortcuts/shortcut-expense.png",
                sizes: "96x96",
                type: "image/png",
              },
            ],
          },
          {
            name: "Agenda de Hoje",
            short_name: "Agenda",
            description: "Abrir compromissos e tarefas do dia",
            url: "/?tab=agenda",
            icons: [
              {
                src: "/shortcuts/shortcut-agenda.png",
                sizes: "96x96",
                type: "image/png",
              },
            ],
          },
          {
            name: "Datas-Chave (Marcos)",
            short_name: "Marcos",
            description: "Ver contagens regressivas e planos de preparação",
            url: "/?tab=agenda&view=milestones",
            icons: [
              {
                src: "/shortcuts/shortcut-milestones.png",
                sizes: "96x96",
                type: "image/png",
              },
            ],
          },
          {
            name: "Pipeline de Vagas",
            short_name: "Vagas",
            description: "Acompanhar candidaturas e follow-ups",
            url: "/?tab=jobs",
            icons: [
              {
                src: "/shortcuts/shortcut-jobs.png",
                sizes: "96x96",
                type: "image/png",
              },
            ],
          },
        ],
        share_target: {
          action: "/",
          method: "GET",
          params: {
            title: "share_title",
            text: "share_text",
            url: "share_url",
          },
        },
      },
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        importScripts: ["/push-sw.js"],
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        navigateFallback: "index.html",
      },
    }),
  ],
  server: {
    host: true,
    port: 5173,
  },
});
