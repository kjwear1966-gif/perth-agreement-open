import { handle } from '../lib/circles/api.js';
export const config = { maxDuration: 300 };
export default function h(req, res) { return handle(req, res); }
