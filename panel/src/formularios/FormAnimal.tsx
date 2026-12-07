import { useState } from 'react'
import { CampoArea, CampoCasilla, CampoSelect, CampoTexto, Opciones } from '../components/Campos'
import { Dialogo } from '../components/Dialogo'
import { ErrorCarga, Esqueleto } from '../components/Estado'
import { FormularioDialogo } from '../components/FormularioDialogo'
import { listarAnimales, listarPropietarios } from '../data/consultas'
import { ejecutar } from '../data/ejecutar'
import type { Animal, Propietario } from '../data/tipos'
import { useConsulta } from '../data/useConsulta'
import { CATEGORIAS, ESTADOS_PRODUCTIVOS, MOTIVOS_BAJA, ORIGENES, SEXOS } from '../lib/etiquetas'
import { formatoChip, interpretarLectura } from '../lib/lectura'
import { textoDiio } from '../lib/formato'
import { hoyISO, opcional, type PropsForm } from './base'

interface Props extends PropsForm {
  /** null = animal nuevo. */
  animal: Animal | null
  /** Animal nuevo desde el lector: chip y DIIO ya cargados. */
  inicial?: { chip?: string | null; diio?: string | null }
  /** Recibe el id del animal guardado (el lector muestra su ficha). */
  alGuardar?: (id: number) => void
}

interface CuerpoProps extends Props {
  propietarios: Propietario[]
  madres: Animal[]
  padres: Animal[]
}

/** Sexo que corresponde a la categoría (el ternero puede ser hembra o macho). */
function sexoDeCategoria(categoria: string): string | null {
  if (categoria === 'VACA' || categoria === 'VAQUILLA') return 'HEMBRA'
  if (categoria === 'TORO') return 'MACHO'
  return null
}

function etiquetaMadre(a: Animal): string {
  return a.diio ? textoDiio(a.diio) : `Sin DIIO (n.º ${a.id})`
}

function CuerpoAnimal({ animal, inicial, alGuardar, propietarios, madres, padres, onCerrar, alExito }: CuerpoProps) {
  const [diio, setDiio] = useState(animal?.diio?.trim() ?? inicial?.diio ?? '')
  const [chip, setChip] = useState(animal?.chip ?? inicial?.chip ?? '')
  const [sexo, setSexo] = useState(animal?.sexo ?? '')
  const [padre, setPadre] = useState(animal?.padre_id ? String(animal.padre_id) : animal?.padre_externo ? 'externo' : '')
  const [padreExterno, setPadreExterno] = useState(animal?.padre_externo ?? '')
  const [categoria, setCategoria] = useState(animal?.categoria ?? 'VACA')
  const [estado, setEstado] = useState(animal?.estado_productivo ?? '')
  const [propietario, setPropietario] = useState(animal?.propietario_id ? String(animal.propietario_id) : '')
  const [nacimiento, setNacimiento] = useState(animal?.fecha_nacimiento ?? '')
  const [madre, setMadre] = useState(animal?.madre_id ? String(animal.madre_id) : '')
  const [origen, setOrigen] = useState(animal?.origen_ingreso ?? 'NACIDO_EN_PREDIO')
  const [obs, setObs] = useState(animal?.observaciones ?? '')

  const sexoFijo = sexoDeCategoria(categoria)
  // El chip se puede pegar o pistolear con cualquier formato; se guarda en 15 dígitos
  const chipLeido = chip.trim() ? interpretarLectura(chip)?.chip ?? null : null

  function validar(): string | null {
    if (diio.trim() && !/^[0-9]{9}$/.test(diio.trim())) return 'El DIIO debe tener 9 dígitos.'
    if (chip.trim() && !chipLeido) return 'El chip debe tener 15 dígitos (por ejemplo 982 000123456789).'
    if (categoria === 'TERNERO' && !sexo) return 'Indica si el ternero es hembra o macho.'
    if (padre === 'externo' && !padreExterno.trim()) return 'Escribe el padre (toro de otro predio o pajuela).'
    if (nacimiento && nacimiento > hoyISO()) return 'La fecha de nacimiento no puede ser futura.'
    return null
  }

  const enviar = async () => {
    const id = await ejecutar<number>('fn_guardar_animal', {
      p_id: animal?.id ?? null,
      p: {
        chip: chipLeido,
        sexo: sexoFijo ?? opcional(sexo),
        padre_id: padre && padre !== 'externo' ? Number(padre) : null,
        padre_externo: padre === 'externo' ? opcional(padreExterno) : null,
        diio: opcional(diio),
        categoria,
        estado_productivo: categoria === 'VACA' ? opcional(estado) : null,
        propietario_id: propietario ? Number(propietario) : null,
        fecha_nacimiento: opcional(nacimiento),
        madre_id: madre ? Number(madre) : null,
        origen_ingreso: origen,
        observaciones: opcional(obs),
      },
    })
    alGuardar?.(id)
  }

  return (
    <FormularioDialogo
      titulo={animal ? `Editar animal ${textoDiio(animal.diio)}` : 'Nuevo animal'}
      exito={animal ? 'Animal actualizado.' : 'Animal registrado.'}
      validar={validar}
      enviar={enviar}
      alExito={alExito}
      onCerrar={onCerrar}
    >
      <CampoTexto
        etiqueta="DIIO (opcional)"
        inputMode="numeric"
        maxLength={9}
        value={diio}
        onChange={(e) => setDiio(e.target.value)}
        ayuda="9 dígitos. Déjalo vacío si el animal aún no tiene caravana."
      />
      <CampoTexto
        etiqueta="Chip electrónico (opcional)"
        inputMode="numeric"
        maxLength={40}
        value={chip}
        onChange={(e) => setChip(e.target.value)}
        ayuda={chipLeido ? `Se guardará como ${formatoChip(chipLeido)}.` : 'El número que muestra el bastón al leer el arete (15 dígitos).'}
      />
      <CampoSelect etiqueta="Categoría" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
        <Opciones mapa={CATEGORIAS} />
      </CampoSelect>
      {sexoFijo ? (
        <p className="campo-ayuda">Sexo: {SEXOS[sexoFijo]}</p>
      ) : (
        <CampoSelect etiqueta="Sexo" value={sexo} onChange={(e) => setSexo(e.target.value)}>
          <option value="">Elige</option>
          <Opciones mapa={SEXOS} />
        </CampoSelect>
      )}
      {categoria === 'VACA' && (
        <CampoSelect etiqueta="Estado productivo" value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="">Sin definir</option>
          <Opciones mapa={ESTADOS_PRODUCTIVOS} />
        </CampoSelect>
      )}
      <CampoSelect etiqueta="Propietario" value={propietario} onChange={(e) => setPropietario(e.target.value)}>
        <option value="">Propio del predio</option>
        {propietarios.map((p) => (
          <option key={p.id} value={p.id}>{p.nombre_completo}</option>
        ))}
      </CampoSelect>
      <CampoTexto etiqueta="Fecha de nacimiento (opcional)" type="date" max={hoyISO()} value={nacimiento} onChange={(e) => setNacimiento(e.target.value)} />
      <CampoSelect etiqueta="Madre (opcional)" value={madre} onChange={(e) => setMadre(e.target.value)}>
        <option value="">Sin registrar</option>
        {madres.map((m) => (
          <option key={m.id} value={m.id}>{etiquetaMadre(m)}</option>
        ))}
      </CampoSelect>
      <CampoSelect etiqueta="Padre (opcional)" value={padre} onChange={(e) => setPadre(e.target.value)}>
        <option value="">Sin registrar</option>
        <option value="externo">Toro de otro predio o pajuela (escribirlo)</option>
        {padres.map((m) => (
          <option key={m.id} value={m.id}>{etiquetaMadre(m)}</option>
        ))}
      </CampoSelect>
      {padre === 'externo' && (
        <CampoTexto etiqueta="Padre" maxLength={120} value={padreExterno} onChange={(e) => setPadreExterno(e.target.value)}
          ayuda="Por ejemplo: «Pajuela Holstein 123» o «Toro de Agrícola X»." />
      )}
      <CampoSelect etiqueta="Origen del ingreso" value={origen} onChange={(e) => setOrigen(e.target.value)}>
        <Opciones mapa={ORIGENES} />
      </CampoSelect>
      <CampoArea etiqueta="Observaciones (opcional)" value={obs} onChange={(e) => setObs(e.target.value)} />
    </FormularioDialogo>
  )
}

/** Carga propietarios activos y posibles madres, y luego muestra el formulario. */
export function FormAnimal(props: Props) {
  const props_ = useConsulta(listarPropietarios, [])
  const anim = useConsulta(listarAnimales, [])
  if (props_.estado === 'error' || anim.estado === 'error') {
    return (
      <Dialogo titulo="Animal" onCerrar={props.onCerrar}>
        <ErrorCarga onReintentar={() => { props_.recargar(); anim.recargar() }} />
        <div className="form-acciones">
          <button type="button" className="btn" onClick={props.onCerrar}>Cerrar</button>
        </div>
      </Dialogo>
    )
  }
  if (!props_.datos || !anim.datos) {
    return (
      <Dialogo titulo="Animal" onCerrar={props.onCerrar}>
        <Esqueleto filas={4} />
      </Dialogo>
    )
  }
  const propietarios = props_.datos.filter((p) => p.activo || p.id === props.animal?.propietario_id)
  const madres = anim.datos.filter((a) => (a.categoria === 'VACA' || a.categoria === 'VAQUILLA') && a.id !== props.animal?.id)
  const padres = anim.datos.filter((a) => (a.categoria === 'TORO' || a.sexo === 'MACHO') && a.id !== props.animal?.id)
  return <CuerpoAnimal {...props} propietarios={propietarios} madres={madres} padres={padres} />
}

export function FormBaja({ animal, onCerrar, alExito }: { animal: Animal } & PropsForm) {
  const [fecha, setFecha] = useState(hoyISO())
  const [motivo, setMotivo] = useState('VENTA')
  const [confirma, setConfirma] = useState(false)
  const motivos = animal.propietario_id ? MOTIVOS_BAJA : Object.fromEntries(Object.entries(MOTIVOS_BAJA).filter(([k]) => k !== 'DEVOLUCION'))

  function validar(): string | null {
    if (!fecha || fecha > hoyISO()) return 'La fecha de baja es obligatoria y no puede ser futura.'
    return confirma ? null : 'Marca la confirmación para dar de baja al animal.'
  }

  return (
    <FormularioDialogo
      titulo={`Dar de baja al animal ${textoDiio(animal.diio)}`}
      textoEnviar="Dar de baja"
      exito="Animal dado de baja."
      peligro
      validar={validar}
      enviar={() => ejecutar('fn_dar_baja_animal', { p_id: animal.id, p_fecha: fecha, p_motivo: motivo })}
      alExito={alExito}
      onCerrar={onCerrar}
    >
      <CampoTexto etiqueta="Fecha de baja" type="date" max={hoyISO()} value={fecha} onChange={(e) => setFecha(e.target.value)} />
      <CampoSelect etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)}>
        <Opciones mapa={motivos} />
      </CampoSelect>
      <p className="advertencia">Una vez dado de baja, el animal ya no se puede editar ni tratar.</p>
      <CampoCasilla
        etiqueta={`Confirmo que quiero dar de baja al animal ${textoDiio(animal.diio)}`}
        checked={confirma}
        onChange={(e) => setConfirma(e.target.checked)}
      />
    </FormularioDialogo>
  )
}
