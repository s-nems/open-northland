import { filmPoster } from './poster.js';
import { type FilmWorkerPort, serveFilms } from './serve.js';

serveFilms(globalThis as unknown as FilmWorkerPort, filmPoster);
