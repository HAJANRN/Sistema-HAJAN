import { clientesDaCarga, mesmoCliente, ordemDeEntrega } from './paradas.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gravar } from '../emissor/emissorBanco.js';
import { assinaturaDoPedido, lerPrevisaoMaps, origemDaSigla } from './previsaoMaps.js';
import { getDistance, getEtaSettings } from '../base/store.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const COORDS_FILE = path.join(here, '..', 'data', 'municipios.json');

const START_HOUR = 8;
const END_HOUR = 18;
const ROAD_FACTOR = 1.25;

let coords = null;
const byName = new Map();
const resolved = new Map();

const norm = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function load() {
  if (coords) return;
  coords = JSON.parse(fs.readFileSync(COORDS_FILE, 'utf8'));
  for (const [key, point] of Object.entries(coords)) {
    const [name, uf] = key.split('|');
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push({ point, uf });
  }
}

export function cityKey(city, uf) {
  return `${norm(city)}|${String(uf ?? '')
    .trim()
    .toUpperCase()}`;
}

export function resolve(city, uf) {
  load();
  const name = norm(city);
  if (!name) return null;
  const state = String(uf ?? '')
    .trim()
    .toUpperCase();
  const cacheKey = `${name}|${state}`;
  if (resolved.has(cacheKey)) return resolved.get(cacheKey);
  let found = null;
  if (state && coords[`${name}|${state}`]) found = { point: coords[`${name}|${state}`], uf: state };
  else {
    const matches = byName.get(name);
    found = matches?.length === 1 ? matches[0] : null;
  }
  resolved.set(cacheKey, found);
  return found;
}

const EARTH_KM = 6371;

export function haversine([lat1, lon1], [lat2, lon2]) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(a));
}

const pad = (value) => String(value).padStart(2, '0');
const toLocalISO = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

const HOUR_MS = 3600 * 1000;

const startOfDay = (date) => {
  const next = new Date(date);
  next.setHours(START_HOUR, 0, 0, 0);
  return next;
};

/**
 * A data do pedido é a data real da primeira entrega, inclusive sábado ou domingo:
 * o relógio só anda para frente (fim de 18:00 vira 08:00 do dia seguinte), nunca pula dias.
 */
function clampToWindow(date) {
  const hour = date.getHours() + date.getMinutes() / 60;
  if (hour > END_HOUR) {
    const next = startOfDay(date);
    next.setDate(next.getDate() + 1);
    return next;
  }
  if (hour < START_HOUR) return startOfDay(date);
  return date;
}

/** O carro chegaria, pela sequência, num dia depois do agendamento combinado. */
const arrivesAfter = (natural, anchor) =>
  anchor !== null && toLocalISO(natural).slice(0, 10) > toLocalISO(anchor).slice(0, 10);

const KM_POR_DIA = 600;
const DESCANSO_MS = 11 * HOUR_MS;
const DOMINGO = 0;
const SABADO = 6;

/** Primeiro momento em que dá para descarregar: dentro de 08:00–18:00 e em dia útil (nenhum cliente recebe sábado ou domingo). */
function proximaDescarga(chegada) {
  let momento = clampToWindow(chegada);
  while ([SABADO, DOMINGO].includes(momento.getDay())) {
    momento = startOfDay(new Date(momento.getTime() + 24 * HOUR_MS));
  }
  return momento;
}

/**
 * Anda um trecho respeitando o limite de 600 km por dia do motorista: ao completar os quilômetros do dia o carro pára,
 * descansa 11 horas e segue. Devolve o relógio na chegada e os quilômetros já rodados no dia.
 */
function dirigir(relogio, kmDoDia, trecho) {
  let clock = relogio;
  let km = kmDoDia;
  let restanteKm = trecho.metros / 1000;
  let restanteMs = trecho.segundos * 1000;
  while (restanteKm > 0 && km + restanteKm > KM_POR_DIA) {
    const cabe = KM_POR_DIA - km;
    const fracao = cabe / restanteKm;
    clock = new Date(clock.getTime() + restanteMs * fracao + DESCANSO_MS);
    restanteMs -= restanteMs * fracao;
    restanteKm -= cabe;
    km = 0;
  }
  return { clock: new Date(clock.getTime() + restanteMs), km: km + restanteKm };
}

/**
 * Previsão a partir da emissão da nota: parte da saída e soma o tempo de trecho do Google, com no máximo 600 km por dia
 * (depois, 11 horas de descanso). A descarga só acontece das 08:00 às 18:00 em dia útil; quem chega fora disso espera.
 * Uma espera de 11 horas ou mais conta como o descanso do motorista.
 */
function estimateWithMaps(order, list, maps, stopMinutes) {
  let clock = new Date(`${maps.saida}:00`);
  let kmDoDia = 0;
  let anterior = null;
  return list.map((delivery, index) => {
    // outra nota da mesma parada: mesmo horário, sem contar descarga nem estrada de novo
    if (anterior && mesmaNota(list[index - 1], delivery)) return { ...anterior, seq: delivery.seq, late: false };
    const place = resolve(delivery.city, delivery.uf);
    const partida = index > 0 ? new Date(clock.getTime() + stopMinutes * 60 * 1000) : clock;
    const rodado = dirigir(partida, kmDoDia, maps.trechos[index]);
    const natural = proximaDescarga(rodado.clock);
    const anchor = delivery.scheduledAt
      ? clampToWindow(new Date(`${delivery.scheduledAt}T${pad(START_HOUR)}:00:00`))
      : null;
    const chegada = anchor ?? natural;
    kmDoDia = chegada.getTime() - rodado.clock.getTime() >= DESCANSO_MS ? 0 : rodado.km;
    clock = chegada;
    anterior = {
      seq: delivery.seq,
      eta: toLocalISO(chegada),
      uf: place?.uf ?? delivery.uf,
      late: index > 0 && arrivesAfter(natural, anchor),
      origemPrevisao: 'maps',
    };
    return anterior;
  });
}

/** Mesmo cliente e sem agendamento próprio (o horário marcado à mão vale sempre). */
function mesmaNota(antes, depois) {
  return mesmoCliente(antes, depois) && (!depois.scheduledAt || depois.scheduledAt === antes.scheduledAt);
}

/** Na ordem da rota, com o agendamento de uma linha valendo para as outras do mesmo cliente. */
function rotaPorCliente(entregas) {
  return clientesDaCarga(entregas).flatMap((linhas) => {
    const agendado = linhas.find((e) => e.scheduledAt)?.scheduledAt;
    return agendado ? linhas.map((e) => ({ ...e, scheduledAt: e.scheduledAt || agendado })) : linhas;
  });
}

export function estimateDeliveries(order, settings = getEtaSettings(), maps = null) {
  const list = rotaPorCliente(order.deliveries);
  if (maps && maps.trechos.length === list.length) return estimateWithMaps(order, list, maps, settings.stopMinutes);
  if (!order.deliveryDate) return list.map((delivery) => ({ seq: delivery.seq, eta: null, late: false, origemPrevisao: 'estimativa' }));
  const { speedKmh, stopMinutes } = settings;
  const stopHours = stopMinutes / 60;
  let clock = clampToWindow(new Date(`${order.deliveryDate}T${pad(START_HOUR)}:00:00`));
  let previous = null;
  let prevMeta = null;

  let anterior = null;
  const linha = (delivery, index) => {
    if (anterior && mesmaNota(list[index - 1], delivery)) return { ...anterior, seq: delivery.seq, late: false };
    const place = resolve(delivery.city, delivery.uf);
    const point = place?.point ?? null;
    const uf = place?.uf ?? delivery.uf;
    const anchor = delivery.scheduledAt
      ? clampToWindow(new Date(`${delivery.scheduledAt}T${pad(START_HOUR)}:00:00`))
      : null;
    if (index === 0) {
      if (anchor) clock = anchor;
      previous = point;
      prevMeta = { city: delivery.city, uf };
      return { seq: delivery.seq, eta: toLocalISO(clock), uf, late: false, origemPrevisao: 'estimativa' };
    }
    if (previous && point) {
      const road = getDistance(cityKey(prevMeta.city, prevMeta.uf), cityKey(delivery.city, uf));
      const km = road?.km ?? haversine(previous, point) * ROAD_FACTOR;
      const natural = clampToWindow(new Date(clock.getTime() + (km / speedKmh + stopHours) * HOUR_MS));
      clock = anchor ?? natural;
      previous = point;
      prevMeta = { city: delivery.city, uf };
      return { seq: delivery.seq, eta: toLocalISO(clock), uf, late: arrivesAfter(natural, anchor), origemPrevisao: 'estimativa' };
    }
    const natural = clampToWindow(new Date(clock.getTime() + stopHours * HOUR_MS));
    clock = anchor ?? natural;
    if (point) {
      previous = point;
      prevMeta = { city: delivery.city, uf };
    }
    return { seq: delivery.seq, eta: anchor ? toLocalISO(anchor) : null, uf, late: arrivesAfter(natural, anchor), origemPrevisao: 'estimativa' };
  };
  return list.map((delivery, index) => (anterior = linha(delivery, index)));
}

/** Tempos do Google guardados para este carro; qualquer falha (banco, unidade) vira `null` e vale o cálculo atual. */
function previsaoGuardada(order) {
  try {
    const db = gravar();
    const origem = origemDaSigla(db, order.route);
    if (!origem) return null;
    const paradas = ordemDeEntrega(order.deliveries).map((d) => ({ cidade: d.city, uf: d.uf }));
    return lerPrevisaoMaps(db, order.id, assinaturaDoPedido(origem, paradas));
  } catch {
    return null;
  }
}

export function withEstimates(order, settings = getEtaSettings()) {
  if (!order) return order;
  const rows = new Map(estimateDeliveries(order, settings, previsaoGuardada(order)).map((item) => [item.seq, item]));
  return {
    ...order,
    deliveries: order.deliveries.map((delivery) => {
      const row = rows.get(delivery.seq);
      return { ...delivery, uf: row?.uf ?? delivery.uf, eta: row?.eta ?? null, late: row?.late ?? false, origemPrevisao: row?.origemPrevisao ?? 'estimativa' };
    }),
  };
}
