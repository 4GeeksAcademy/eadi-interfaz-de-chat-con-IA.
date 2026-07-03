# Chat IA con Next.js + Groq

Aplicacion de chat mobile-first con:

- Next.js App Router
- React
- TypeScript
- Tailwind CSS
- API interna para Groq usando un modelo Llama 3

## Configuracion

1. Instala dependencias:

```bash
npm install
```

2. Usa el archivo `.env` del proyecto y completa sus variables:

```env
GROQ_API_KEY=tu_api_key_real
GROQ_MODEL=llama-3.1-8b-instant
```

## Ejecucion

```bash
npm run dev
```

Abre `http://localhost:3000`.

## Funcionalidades implementadas

- Chat interactivo con envio de mensajes y respuesta de IA.
- Historial completo enviado en cada request a Groq.
- Mensajes usuario a la derecha e IA a la izquierda.
- Layout desktop sin scroll de pagina:
	- Chat a la izquierda (70%) con scroll independiente.
	- Panel de metricas a la derecha (30%).
- Layout mobile con chat a pantalla completa y menu hamburguesa para metricas.
- Panel de metricas con:
	- Tokens de la ultima respuesta.
	- Tokens acumulados de sesion.
	- Modelo, tiempo de respuesta y tokens por segundo.
- Persistencia de historial y metricas en localStorage.
- Boton de eliminar historial.
- Manejo robusto de errores de red/API.

## Backend seguro

La API key no se expone al frontend.

- Frontend llama a `/api/chat`.
- La ruta `app/api/chat/route.ts` usa `process.env.GROQ_API_KEY` para llamar a Groq.
