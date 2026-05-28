import * as THREE from 'three';
import {VRButton} from 'three/addons/webxr/VRButton.js';
import { XRControllerModelFactory} from 'three/addons/webxr/XRControllerModelFactory.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

// 1. VARIABLES GLOBALES
//--- VARIABLES DE CAMCARA ---
let cameraRig;
let scene, camera, renderer, controls;
let controller1, controller2;
let controllerGrip1, controllerGrip2;
// --- VARIABLES HUD VR ---
let vrHUDCanvas, vrHUDContext, vrHUDTexture, vrHUDMesh;
const vrMovement = {
    forward: 0,
    side: 0
};
let boxPersonaje = new THREE.Box3();
// ---VARIABLES ENEMIGOS---
const MAX_ENEMIGOS = 3;
let enemigos = [];
let proyectiles = [];
let gameOver = false;
const DISTANCIA_DETECCION = 7; // Distancia a la que los enemigos pueden "atrapar" al jugador
const DistanciaAtaque = 0.7; // Distancia a la que el enemigo puede atacar al jugador
// --VARIABLES DE TIEMPO--
let tiempoRestante = 500; // Tiempo en segundos para el modo contrarreloj
let juegoPausado = false;
let botonAPresionadoAnterior = false;
let enemigosEliminados = 0; // Contador de enemigos eliminados
const OBJETIVO_BAJAS = 50; // Número de bajas para ganar
let intervaloTiempo = null;
let murosColision = [];
// 1. VARIABLES GLOBALES
const teclas = { w: false, a: false, s: false, d: false }; // <-- NUEVA VARIABLE
let personajeOcupado = false;
let luzFuego;
let musicaFondo;
let mixerBandera;
let mixer, character;
let clock = new THREE.Clock();

// Variables de animación
let currentAction;
let animCaminar, animRecargar, animDisparar, animIdle;
let animCaminarAtras, animCaminarIzq, animCaminarDer;
const MAX_MUNICION = 30;
let municionActual = MAX_MUNICION;
// Variables de sonido
let sonidoRecarga, sonidoDisparo;

init();
animate();

function init() {
    const container = document.getElementById('canvas-container');

    // --- ESCENA Y NIEBLA ---
    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xcccccc, 10, 50); // Requerimiento: Niebla gris clara [cite: 16]

    // --- RENDERER ---
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.xr.enabled = true;
    renderer.xr.addEventListener('sessionstart', () => { juegoPausado = true; });
    renderer.xr.addEventListener('sessionend', () => { juegoPausado = false; });
    document.body.appendChild(VRButton.createButton(renderer));
    renderer.setSize(window.innerWidth, window.innerHeight - 80); // Ajuste por el footer
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    container.appendChild(renderer.domElement);

    // --- CÁMARA ---
    camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.01, 1000);
    cameraRig = new THREE.Group();
    cameraRig.add(camera);
    scene.add(cameraRig);
    inicializarVRHUD(); // Configura el HUD para VR

    // --- CONTROLES DE CÁMARA ---
    //controls = new OrbitControls(camera, renderer.domElement);
    //controls.target.set(0, 1, 0);
    //controls.update();

    // --- ILUMINACIÓN Y HDR ---
    cargarHDR();
    
    // Iluminación extra para asegurar que las sombras se vean bien [cite: 15]
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.5);
    dirLight.position.set(5, 10, 7);
    dirLight.castShadow = true;
    scene.add(dirLight);

    //---CONTROLES VR---
    configurarVR();

    // --- ENTORNO Y OBJETOS ---
    crearPiso();
    cargarObjetosFisicos();
    crearFronteras();

    // --- CARGAR PERSONAJE FBX ---
    cargarPersonajeFBX();
    cargarEnemigos();

    // --- CONFIGURAR AUDIO ---
    configurarAudio();
    // --- INICIAR CRONÓMETRO ---
    iniciarCronometro();

    // --- EVENTOS ---
    window.addEventListener('resize', onWindowResize);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
}

function configurarVR() {

    // CONTROL DERECHO
    controller1 = renderer.xr.getController(0);
    cameraRig.add(controller1);

    // CONTROL IZQUIERDO
    controller2 = renderer.xr.getController(1);
    cameraRig.add(controller2);

    // MODELOS DE MANOS
    const controllerModelFactory = new XRControllerModelFactory();

    controllerGrip1 = renderer.xr.getControllerGrip(0);
    controllerGrip1.add(controllerModelFactory.createControllerModel(controllerGrip1));
    cameraRig.add(controllerGrip1);

    controllerGrip2 = renderer.xr.getControllerGrip(1);
    controllerGrip2.add(controllerModelFactory.createControllerModel(controllerGrip2));
    cameraRig.add(controllerGrip2);

    // DISPARO CON GATILLO DERECHO
    controller1.addEventListener('selectstart', () => {

        if (personajeOcupado || juegoPausado || gameOver) return;

        if (municionActual > 0) {

            municionActual--;
            actualizarHUDMunicion();

            personajeOcupado = true;

            cambiarAnimacion(animDisparar);

            if(sonidoDisparo && !sonidoDisparo.isPlaying){
                sonidoDisparo.play();
            }

            verificarDisparo();
            crearProyectil();

        }
    });

    // RECARGA CON BOTÓN A/X
    controller1.addEventListener('squeezestart', () => {

        if (!personajeOcupado || juegoPausado || gameOver && municionActual < MAX_MUNICION) {

            personajeOcupado = true;

            cambiarAnimacion(animRecargar);

            municionActual = MAX_MUNICION;

            actualizarHUDMunicion();

            if(sonidoRecarga && !sonidoRecarga.isPlaying){
                sonidoRecarga.play();
            }
        }
    });

}

function cargarHDR() {
    // Requerimiento: Ambiente 360 HDR 
    new RGBELoader()
        .setPath('models/rgbe/')
        .load('preller_drive_4k.hdr', function (texture) {
            texture.mapping = THREE.EquirectangularReflectionMapping;
            scene.background = texture;
            scene.environment = texture; // Da iluminación realista al personaje
        });
}

function crearPiso() {
    const texturaPiso = new THREE.TextureLoader().load('models/textures/textpasto.jpg');
    texturaPiso.wrapS = THREE.RepeatWrapping;
    texturaPiso.wrapT = THREE.RepeatWrapping;
    texturaPiso.repeat.set(10, 10); // Repetir la textura para que no se vea estirada

    const materialPiso = new THREE.MeshStandardMaterial({ 
        map: texturaPiso,
        roughness: 0.8
    });

    const meshPiso = new THREE.Mesh(new THREE.PlaneGeometry(50, 50), materialPiso);
    meshPiso.rotation.x = -Math.PI / 2;
    meshPiso.receiveShadow = true;
    scene.add(meshPiso);
}

function cargarObjetosFisicos() {
    // Requerimiento: Mínimo 5 elementos 3D [cite: 17]
    const geoCaja = new THREE.BoxGeometry(1, 1, 1);
    const matCaja = new THREE.MeshStandardMaterial({ color: 0x8b4513 });
    
    
}

function cargarMuro(x, z, rotacionY) {
    const loader = new GLTFLoader();
    
    // Ruta basada en tu carpeta models/gltf/
    loader.load('models/gltf/paredRocosa.glb', function (gltf) {
        const muro = gltf.scene;
        
        // Ajustar escala (los modelos de Sketchfab a veces vienen muy grandes)
        muro.scale.set(0.25, 0.25, 0.25); 
        
        // Posicionar según los parámetros que le pases a la función
        muro.position.set(x, 0, z);
        muro.rotation.y = rotacionY;

        // Configurar sombras [cite: 15]
        muro.traverse(function (child) {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
            }
        });

        scene.add(muro);
        muro.updateMatrixWorld(true);

        // 2. Recorremos todas las piezas del modelo para crearles su caja
        muro.traverse(function (child) {
            if (child.isMesh) {
                // Creamos la caja exacta para esta pieza
                const cajaObstaculo = new THREE.Box3().setFromObject(child);
                // La metemos a nuestra lista global
                murosColision.push(cajaObstaculo);
            }
        });
        
        // IMPORTANTE PARA COLISIONES: 
        // Aquí guardaremos la "caja invisible" del muro más adelante
        // murosColision.push(new THREE.Box3().setFromObject(muro));
        
    }, undefined, function (error) {
        console.error('Error al cargar el muro:', error);
    });
}

// Ejemplo para colocar 5 muros en diferentes posiciones
cargarMuro(-15, 0, 0);
cargarMuro(-15, -15, 0);
cargarMuro(-10, 15, Math.PI / 2);
cargarMuro(5, 15, Math.PI / 2);
//cargarMuro(-5, -5, Math.PI / 10);

// Asegúrate de tener este arreglo declarado arriba en tu archivo (en la sección de variables globales)
// let murosColision = [];

function cargarBarrera(x, z, rotacionY) {
    const loader = new GLTFLoader();
    
    loader.load('models/gltf/barricadas.glb', function (gltf) {
        const barricada = gltf.scene;
        
        // Ajustar escala y posición
        barricada.scale.set(0.005, 0.005, 0.005); 
        barricada.position.set(x, 0, z);
        barricada.rotation.y = rotacionY;

        scene.add(barricada);
        
        // 1. IMPORTANTE: Forzar actualización de coordenadas antes de calcular colisiones
        barricada.updateMatrixWorld(true);

        // 2. Configurar sombras y crear las "cajas invisibles" individuales
        barricada.traverse(function (child) {
            if (child.isMesh) {
                // Sombras
                child.castShadow = true;
                child.receiveShadow = true;
                // 3. Crear caja de colisión para esta pieza en específico (tarima, muro, etc.)
                const cajaIndividual = new THREE.Box3().setFromObject(child);
                // 4. Guardarla en nuestra lista global de colisiones
                murosColision.push(cajaIndividual);
            }
        });
        
    }, undefined, function (error) {
        console.error('Error al cargar barricada:', error);
    });
}

// Puedes llamarla múltiples veces para armar tu escenario
cargarBarrera(5, 0, 0);
cargarBarrera(-5, 0, -5);

function cargarFogata(x, z) {
    const loader = new GLTFLoader();
    
    loader.load('models/gltf/campfire.glb', function (gltf) {
        const fogata = gltf.scene;
        
        // Ajustamos posición
        fogata.position.set(x, 0, z);
        // Si el modelo es muy pequeño o grande, ajusta estos valores:
        fogata.scale.set(1, 1, 1); 
        
        scene.add(fogata);
        
        // 1. Actualizar posición para colisiones
        fogata.updateMatrixWorld(true);

        // 2. Crear las cajas de colisión para los troncos
        fogata.traverse(function (child) {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
                // Agregamos la colisión a la misma lista global de los muros
                const cajaFogata = new THREE.Box3().setFromObject(child);
                murosColision.push(cajaFogata);
            }
        });

        // 3. MAGIA: Agregamos la luz dinámica del fuego
        // Color naranja (0xff5500), intensidad 2, distancia 10
        luzFuego = new THREE.PointLight(0xff6600, 2, 15);
        luzFuego.position.set(x, 1.5, z); // La luz sale del centro de la fogata
        luzFuego.castShadow = true;
        luzFuego.shadow.mapSize.width = 1024;
        luzFuego.shadow.mapSize.height = 1024;
        scene.add(luzFuego);

    }, undefined, function (error) {
        console.error('Error al cargar la fogata:', error);
    });
}

// Llama a la función en tu init() para probarla:
cargarFogata(-5, 7, 3);

function crearFronteras() {
    const tamañoMundo = 50; // El mismo tamaño que tu PlaneGeometry del piso
    const grosor = 2;        // Grosor de la pared invisible
    const alto = 10;         // Que sea alta para que el personaje no la salte
    
    // Usamos un material y le decimos visible: false para que no se vea en el juego
    const geoFronteraHoriz = new THREE.BoxGeometry(tamañoMundo, alto, grosor);
    const geoFronteraVert = new THREE.BoxGeometry(grosor, alto, tamañoMundo);
    const matFrontera = new THREE.MeshBasicMaterial({ visible: false }); 

    // 1. Frontera Norte (Fondo)
    const muroNorte = new THREE.Mesh(geoFronteraHoriz, matFrontera);
    muroNorte.position.set(0, alto/2, -tamañoMundo/2);
    muroNorte.updateMatrixWorld(true);
    murosColision.push(new THREE.Box3().setFromObject(muroNorte));

    // 2. Frontera Sur (Frente)
    const muroSur = new THREE.Mesh(geoFronteraHoriz, matFrontera);
    muroSur.position.set(0, alto/2, tamañoMundo/2);
    muroSur.updateMatrixWorld(true);
    murosColision.push(new THREE.Box3().setFromObject(muroSur));

    // 3. Frontera Este (Derecha)
    const muroEste = new THREE.Mesh(geoFronteraVert, matFrontera);
    muroEste.position.set(tamañoMundo/2, alto/2, 0);
    muroEste.updateMatrixWorld(true);
    murosColision.push(new THREE.Box3().setFromObject(muroEste));

    // 4. Frontera Oeste (Izquierda)
    const muroOeste = new THREE.Mesh(geoFronteraVert, matFrontera);
    muroOeste.position.set(-tamañoMundo/2, alto/2, 0);
    muroOeste.updateMatrixWorld(true);
    murosColision.push(new THREE.Box3().setFromObject(muroOeste));
    
    // (Opcional: Si quieres ver las paredes para probar que están bien puestas, 
    // cambia visible: false a visible: true temporalmente)
    // scene.add(muroNorte); scene.add(muroSur); scene.add(muroEste); scene.add(muroOeste);
}

function cargarBandera(x, z) {
    const loader = new GLTFLoader();
    const texturaBanderaMex = new THREE.TextureLoader().load('models/textures/bandera.jpg');
    texturaBanderaMex.flipY = true;
    // Ajusta el nombre del archivo según como lo hayas guardado
    loader.load('models/gltf/bandera.glb', function (gltf) {
        const bandera = gltf.scene;
        bandera.position.set(x, 0, z);
        bandera.scale.set(0.005, 0.005, 0.005); 

        bandera.traverse(function (child) {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
                console.log("Pieza de la bandera: ", child.name);
                //Object_7
                if(child.name === 'Object_7'){
                    const materialTela = new THREE.MeshStandardMaterial({
                        map: texturaBanderaMex,
                        roughness: 0.8,
                        side: THREE.DoubleSide
                    });
                    child.material = materialTela;
                }
            }
        });

        scene.add(bandera);

        // --- CONFIGURAR LA ANIMACIÓN DE LA BANDERA ---
        // Verificamos si el modelo trae animaciones incluidas
        if (gltf.animations && gltf.animations.length > 0) {
            mixerBandera = new THREE.AnimationMixer(bandera);
            // Tomamos la primera animación (ondear) y la reproducimos
            const animacionOndear = mixerBandera.clipAction(gltf.animations[0]);
            animacionOndear.play();
        }

        // --- COLISIÓN (Opcional) ---
        // Si quieres que el personaje choque contra el mástil de la bandera:
        bandera.updateMatrixWorld(true);
        const cajaBandera = new THREE.Box3().setFromObject(bandera);
        murosColision.push(cajaBandera);

    }, undefined, function (error) {
        console.error('Error al cargar la bandera:', error);
    });
}
cargarBandera(6, 10);

function cargarPersonajeFBX() {
    // Requerimiento: Personaje con 3 secuencias de movimiento
    const loader = new FBXLoader();
    loader.setPath('models/fbx/');
    
    // 1. CARGAMOS EL MODELO BASE (Usaremos Strafe como el cuerpo principal)
    loader.load('RelaxPose.fbx', function (object) {
        character = object;
        character.scale.set(0.01, 0.01, 0.01); // Ajuste típico para Mixamo
        
        character.traverse(function (child) {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
            }
        });
        scene.add(character);
        const huesoCabeza = character.getObjectByName('mixamorigHead');
        if(huesoCabeza) {
            huesoCabeza.scale.set(0.001, 0.001, 0.001); 
        }
        const huesoCuello = character.getObjectByName('mixamorigNeck');
        if (huesoCuello) huesoCuello.scale.set(0.001, 0.001, 0.001);
        // --- NUEVO: EQUIPAR EL ARMA EN LA MANO ---
        // Buscamos el hueso de la mano derecha de Mixamo
        const manoDerecha = character.getObjectByName('mixamorigRightHand');
        
        if (manoDerecha) {
            const gltfLoader = new GLTFLoader();
            gltfLoader.load('models/gltf/gun.glb', function (gltf) {
                const arma = gltf.scene;
                
                // 1. Escala del arma (ajusta esto si el arma es muy grande o pequeña)
                arma.scale.set(16, 15, 20); 
                /* NOTA: Como el personaje está escalado a 0.01, a veces los objetos 
                   hijos se hacen diminutos. Si no ves el arma, sube la escala. */

                // 2. Activamos las sombras para el arma
                arma.traverse(function (child) {
                    if (child.isMesh) {
                        child.castShadow = true;
                        child.receiveShadow = true;
                    }
                });

                // 3. Posición y Rotación (Tendrás que jugar con estos números)
                arma.position.set(-2, 22, -2); 
                arma.rotation.set(0, 0, 4.8); 

                // 4. ¡LA MAGIA! Pegamos el arma a la mano
                manoDerecha.add(arma);
            }, undefined, function (error) {
                console.error('Error al cargar el arma:', error);
            });
        } else {
            console.warn('No se encontró el hueso de la mano derecha.');
        }
        // -----------------------------------------

        // Configuramos el Mixer en el modelo base
        mixer = new THREE.AnimationMixer(character);
        // --- NUEVO: ESCUCHAR CUANDO TERMINA UNA ACCIÓN ÚNICA ---
        mixer.addEventListener('finished', function(e) {
            if (e.action === animRecargar || e.action === animDisparar) {
                personajeOcupado = false; // Liberamos al personaje
                
                // Evaluamos si el jugador se quedó presionando alguna tecla de movimiento
                if (teclas.w) cambiarAnimacion(animCaminar);
                else if (teclas.s) cambiarAnimacion(animCaminarAtras);
                else if (teclas.a) cambiarAnimacion(animCaminarIzq);
                else if (teclas.d) cambiarAnimacion(animCaminarDer);
                else cambiarAnimacion(animIdle); // Si no tocaba nada, regresa a relax
            }
        });
        
        // Extraemos la animación de Strafe (que viene en el índice 0 de este archivo)
        animIdle = mixer.clipAction(object.animations[0]);
        
        // Iniciamos con la animación de caminar
        animIdle.play();
        currentAction = animIdle;

        loader.load('Walk Forward.fbx', (obj) => {
            animCaminar = mixer.clipAction(obj.animations[0]);
        });
        loader.load('Walking Backwards.fbx', (obj) => {
            animCaminarAtras = mixer.clipAction(obj.animations[0]);
        });
        loader.load('Walk Right.fbx', (obj) => {
            animCaminarDer = mixer.clipAction(obj.animations[0]);
        });
        loader.load('Walk Left.fbx', (obj) => {
            animCaminarIzq = mixer.clipAction(obj.animations[0]);
        });

        // 2. CARGAMOS LA ANIMACIÓN DE RECARGA
        loader.load('Reloading.fbx', function (reloadingObject) {
            // No agregamos reloadingObject a la escena, solo le robamos la animación
            animRecargar = mixer.clipAction(reloadingObject.animations[0]);
            // Hacemos que la recarga se ejecute una sola vez y no en bucle
            animRecargar.setLoop(THREE.LoopOnce);
            animRecargar.clampWhenFinished = true; // Se queda en el último frame al terminar
        });

        // 3. CARGAMOS LA ANIMACIÓN DE DISPARO
        loader.load('Gunplay.fbx', function (gunplayObject) {
            // Igual que antes, solo extraemos la animación
            animDisparar = mixer.clipAction(gunplayObject.animations[0]);
            animDisparar.setLoop(THREE.LoopOnce);
            animDisparar.clampWhenFinished = true;
            // Opcional: Si el disparo es de un solo tiro, quitar el bucle.
            // animDisparar.setLoop(THREE.LoopOnce);
        });
    });
}

function iniciarCronometro() {
    if (intervaloTiempo) clearInterval(intervaloTiempo);

    intervaloTiempo = setInterval(() => {
        // NUEVO: Si está pausado o en game over, el reloj no avanza
        if (gameOver || juegoPausado) return; 

        tiempoRestante--;
        document.getElementById('txt-tiempo').innerText = tiempoRestante;

        if (tiempoRestante <= 0) {
            clearInterval(intervaloTiempo);
            ejecutarGameOver("¡SE AGOTÓ EL TIEMPO! No lograste sobrevivir.");
        }
    }, 1000); 
}

function verificarDisparo() {
    if (enemigos.length === 0) return;

    // 1. Crear el Raycaster
    // ... dentro de verificarDisparo() ...
    const raycaster = new THREE.Raycaster();
    const origen = character.position.clone();
    origen.y += 0.6; 

    // --- NUEVO: DAÑO EXACTO EN VR ---
    const direccionDisparo = new THREE.Vector3();
    
    if(renderer.xr.isPresenting){
        // El daño invisible se calcula hacia donde miras con las gafas
        camera.getWorldDirection(direccionDisparo);
    } else {
        direccionDisparo.set(0, 0, 1);
        direccionDisparo.applyQuaternion(character.quaternion).normalize();
    }

    raycaster.set(origen, direccionDisparo);
    raycaster.far = 20; 

    // 5. Agrupar los modelos visuales de todos los enemigos vivos para la intersección
    const meshesEnemigos = enemigos.map(e => e.mesh);
    
    // Ejecutar el raycast (true para que revise todos los hijos y piezas del FBX)
    const intersecciones = raycaster.intersectObjects(meshesEnemigos, true);

    if (intersecciones.length > 0) {
        // Conseguimos la pieza exacta de malla (mesh) que tocó el rayo
        const piezaImpactada = intersecciones[0].object;

        // Buscamos hacia arriba en el árbol de nodos de quién es hijo esa pieza
        let indiceEnemigo = -1;
        let ancestro = piezaImpactada;

        while (ancestro && ancestro !== scene) {
            indiceEnemigo = enemigos.findIndex(e => e.mesh === ancestro);
            if (indiceEnemigo !== -1) break; // ¡Encontramos al dueño!
            ancestro = ancestro.parent;
        }

        // 6. Si encontramos al enemigo en nuestra lista global, lo eliminamos
        if (indiceEnemigo !== -1) {
            eliminarEnemigo(indiceEnemigo);
        }
    }
}

function crearProyectil() {
    if (!character) return;

    // 1. Crear la geometría de la bala (una esfera pequeña y alargada)
    const geometria = new THREE.SphereGeometry(0.1, 8, 8);
    // Usamos MeshBasicMaterial para que no dependa de la luz y parezca brillar en la oscuridad
    const material = new THREE.MeshBasicMaterial({ color: 0xffdd00 }); 
    const bala = new THREE.Mesh(geometria, material);

    // 2. Definir el origen de la bala (a la altura del pecho/arma)
    // ... dentro de crearProyectil() ...
    const origen = character.position.clone();
    origen.y += 0.6; 
    //origen.x += -0.4;

    // --- NUEVO: DIRECCIÓN DEL DISPARO VR ---
    const direccionAdelante = new THREE.Vector3();

    if(renderer.xr.isPresenting){
        // En VR, la bala sale disparada exactamente hacia el centro de tu visión
        camera.getWorldDirection(direccionAdelante);
    } else {
        // En PC conservamos tu lógica original
        direccionAdelante.set(0, 0, -1);
        direccionAdelante.applyQuaternion(character.quaternion).normalize();
    }

    origen.addScaledVector(direccionAdelante, 0.8);
    bala.position.copy(origen);
    scene.add(bala);

    // 6. Guardarla en nuestro arreglo global para animarla luego
    proyectiles.push({
        mesh: bala,
        direccion: direccionAdelante,
        velocidad: 40, // Velocidad de la bala (¡muy rápida!)
        distanciaRecorrida: 0,
        distanciaMaxima: 30 // Desaparecerá después de viajar 30 unidades
    });
}

function eliminarEnemigo(index) {
    console.log("¡Enemigo eliminado!");
    
    // 1. Remover el modelo 3D de la escena y del arreglo
    scene.remove(enemigos[index].mesh);
    enemigos.splice(index, 1);

    // 2. RECOMPENSA Y ACTUALIZACIÓN DE CONTADORES
    enemigosEliminados++;
    tiempoRestante += 5; // Aumenta 5 segundos al reloj por cada muerte (puedes cambiarlo a tu gusto)
    
    // Reflejar cambios inmediatamente en la pantalla (HTML)
    document.getElementById('txt-bajas').innerText = enemigosEliminados;
    document.getElementById('txt-tiempo').innerText = tiempoRestante;

    // CONDICIÓN DE VICTORIA: El jugador llegó a 50 bajas
    if (enemigosEliminados >= OBJETIVO_BAJAS) {
        ejecutarVictoria();
        return; // Detiene la regeneración de la horda
    }

    // 3. SISTEMA DE HORDA: Reaparecer un enemigo nuevo después de 3 segundos
    setTimeout(() => {
        if (!gameOver && enemigos.length < MAX_ENEMIGOS) {
            crearUnEnemigo();
        }
    }, 3000);
}

function cargarEnemigos() {
    for (let i = 0; i < MAX_ENEMIGOS; i++) {
        crearUnEnemigo();
    }
}

function crearUnEnemigo() {
    const loader = new FBXLoader();
    loader.setPath('models/fbx/');

    // 1. CARGAR MODELO BASE (El personaje con el cuchillo)
    // CAMBIA 'EnemigoCuchillo.fbx' por el nombre de tu archivo real
    loader.load('Walk With Briefcase.fbx', function (object) {
        
        // Escala y posición aleatoria lejos del jugador
        object.scale.set(0.01, 0.01, 0.01);
        const signoX = Math.random() < 0.5 ? -1 : 1;
        const signoZ = Math.random() < 0.5 ? -1 : 1;
        object.position.set((6 + Math.random() * 5) * signoX, 0, (6 + Math.random() * 5) * signoZ);

        object.traverse(function (child) {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
                // Opcional: clonar material si quieres pintarlo de rojo como antes
            }
        });

        scene.add(object);

        // Crear un AnimationMixer único para este enemigo
        const mixerEnemigo = new THREE.AnimationMixer(object);
        
        // La animación 0 del propio archivo base será su caminata/patrulla
        const actionCaminar = mixerEnemigo.clipAction(object.animations[0]);
        actionCaminar.play();

        // Estructura de datos interna de nuestra IA
        let nuevoEnemigo = {
            mesh: object,
            mixer: mixerEnemigo,
            cajaColision: new THREE.Box3(),
            velocidadPatrulla: 1.0 + Math.random() * 0.5,
            estado: 'patrulla', // Estados: 'patrulla', 'persecucion', 'ataque'
            animActual: actionCaminar,
            animCaminar: actionCaminar,
            animCorrer: null,
            animAtacar: null,
            tiempoDireccion: 0, // Para controlar cada cuánto cambia de dirección en patrulla
            maxTiempoDireccion: 3 + Math.random() * 2 // Cambia dirección cada 3-5 segundos
        };

        // 2. CARGAR ANIMACIÓN DE CORRER (Run Forward)
        loader.load('Unarmed Run Forward.fbx', function (runObj) {
            nuevoEnemigo.animCorrer = mixerEnemigo.clipAction(runObj.animations[0]);

            // 3. CARGAR ANIMACIÓN DE ATAQUE (Melee Attack)
            loader.load('Melee Attack.fbx', function (attackObj) {
                nuevoEnemigo.animAtacar = mixerEnemigo.clipAction(attackObj.animations[0]);
                
                // Configurar el ataque para que pase una sola vez y no se cicle
                nuevoEnemigo.animAtacar.setLoop(THREE.LoopOnce);
                nuevoEnemigo.animAtacar.clampWhenFinished = true;

                // ¡EVENTO CLAVE!: Cuando termine la animación de ataque, matamos al jugador
                mixerEnemigo.addEventListener('finished', function(e) {
                    if (e.action === nuevoEnemigo.animAtacar) {
                        ejecutarGameOver();
                    }
                });

                // Añadimos el enemigo completamente armado a la lista global
                enemigos.push(nuevoEnemigo);
            });
        });

    }, undefined, function (error) {
        console.error('Error al cargar estructura del enemigo:', error);
    });
}

// CONDICIÓN DE DERROTA 2 (Enemigo te elimina) y 1 (Tiempo agotado)
function ejecutarGameOver(mensajePersonalizado) {
    if (gameOver) return;
    gameOver = true;
    
    if (intervaloTiempo) clearInterval(intervaloTiempo);

    // Mensaje por defecto si es que la llamada vino desde el Melee Attack
    const textoFinal = mensajePersonalizado || "¡UN ENEMIGO TE ELIMINÓ! Fin de la partida.";

    // Bloquear controles y mostrar letrero en pantalla
    personajeOcupado = true;
    if (animIdle) cambiarAnimacion(animIdle); // Detener al personaje

    // Crear un letrero flotante de derrota
    const cartel = document.createElement('div');
    cartel.style.position = 'absolute';
    cartel.style.top = '50%';
    cartel.style.left = '50%';
    cartel.style.transform = 'translate(-50%, -50%)';
    cartel.style.background = 'rgba(150, 0, 0, 0.85)';
    cartel.style.color = 'white';
    cartel.style.padding = '30px 50px';
    cartel.style.fontSize = '2.5rem';
    cartel.style.fontFamily = 'Arial, sans-serif';
    cartel.style.borderRadius = '15px';
    cartel.style.textAlign = 'center';
    cartel.innerHTML = `<h1>GAME OVER</h1><p style="font-size: 1.5rem;">${textoFinal}</p><button onclick="location.reload()" style="padding: 10px 20px; font-size: 1.2rem; cursor: pointer;">Reiniciar</button>`;
    
    document.body.appendChild(cartel);
}

// CONDICIÓN DE VICTORIA: Llegar a 50 bajas
function ejecutarVictoria() {
    gameOver = true;
    if (intervaloTiempo) clearInterval(intervaloTiempo);
    personajeOcupado = true;

    // Crear cartel flotante de victoria
    const cartel = document.createElement('div');
    cartel.style.position = 'absolute';
    cartel.style.top = '50%';
    cartel.style.left = '50%';
    cartel.style.transform = 'translate(-50%, -50%)';
    cartel.style.background = 'rgba(0, 120, 0, 0.85)';
    cartel.style.color = 'white';
    cartel.style.padding = '30px 50px';
    cartel.style.fontSize = '2.5rem';
    cartel.style.fontFamily = 'Arial, sans-serif';
    cartel.style.borderRadius = '15px';
    cartel.style.textAlign = 'center';
    cartel.innerHTML = `<h1>¡VICTORIA!</h1><p style="font-size: 1.5rem;">Felicidades, eliminaste a la horda de 50 enemigos.</p><button onclick="location.reload()" style="padding: 10px 20px; font-size: 1.2rem; cursor: pointer;">Jugar de Nuevo</button>`;
    
    document.body.appendChild(cartel);
}

function actualizarHUDMunicion() {
    const textoMunicion = document.getElementById('txt-municion');
    if (textoMunicion) {
        textoMunicion.innerText = municionActual;
        // Si nos quedamos sin balas, poner el texto en rojo
        if (municionActual === 0) {
            textoMunicion.style.color = '#ff3333';
        } else {
            textoMunicion.style.color = '#ffcc00';
        }
    }
}

function configurarAudio() {
    const listener = new THREE.AudioListener();
    camera.add(listener);

    sonidoDisparo = new THREE.Audio(listener);
    sonidoRecarga = new THREE.Audio(listener);
    musicaFondo = new THREE.Audio(listener); // <-- Inicializamos la música

    const audioLoader = new THREE.AudioLoader();
    
    // Cargar disparo
    audioLoader.load('models/rgbe/DisparoSound.mp3', function(buffer) { 
        sonidoDisparo.setBuffer(buffer); 
        sonidoDisparo.setVolume(1); 
    });
    
    // Cargar recarga
    audioLoader.load('models/rgbe/RecargaSound.mp3', function(buffer) { 
        sonidoRecarga.setBuffer(buffer); 
        sonidoRecarga.setVolume(1); 
    });

    // 👇 NUEVO: Cargar Música de Fondo 👇
    // Cambia la ruta por el nombre real de tu archivo de música
    audioLoader.load('models/rgbe/musica.mp3', function(buffer) { 
        musicaFondo.setBuffer(buffer); 
        musicaFondo.setLoop(true);   // Hace que la canción se repita infinitamente
        musicaFondo.setVolume(0.2);  // Volumen bajito (0.2 o 0.3) para que sea "de fondo"
    });
}

function onKeyDown(event) {
    if(!character) return;
    const key = event.key.toLowerCase();
    
    // Si la tecla presionada es w, a, s, d, la marcamos como "encendida" (true)
    if (teclas.hasOwnProperty(key)) {
        teclas[key] = true;
    }
    if (personajeOcupado) return;

    switch(key) {
        case 'q':
            // Rotación matemática limpia, sin interrumpir la animación actual
            character.rotation.y += Math.PI / 2;
            break;
        case 'e':
            character.rotation.y -= Math.PI / 2;
            break;
        case 'r':
            if (!personajeOcupado && municionActual < MAX_MUNICION) { // Solo recarga si le faltan balas
                personajeOcupado = true;
                if(sonidoRecarga && !sonidoRecarga.isPlaying) sonidoRecarga.play();
                cambiarAnimacion(animRecargar);
                
                // Rellenar el cargador a 30
                municionActual = MAX_MUNICION;
                actualizarHUDMunicion();
            }
            break;
        case 'f':
            if (personajeOcupado) return; // Evitar disparar si ya está haciendo otra cosa
            
            if (municionActual > 0) { // <-- SOLO DISPARA SI HAY BALAS
                municionActual--; // Restamos 1 bala
                actualizarHUDMunicion(); // Reflejamos en la pantalla
                
                personajeOcupado = true;
                cambiarAnimacion(animDisparar);
                if(sonidoDisparo && !sonidoDisparo.isPlaying) sonidoDisparo.play();
                
                verificarDisparo();
                crearProyectil(); 
            } else {
                // OPCIONAL: Aquí podrías reproducir un sonido de "clic" de arma vacía
                console.log("¡Cargador vacío! Presiona R para recargar.");
            }
            break;
    }
}

function onKeyUp(event) {
    if(!character) return;
    const key = event.key.toLowerCase();
    
    // Al soltar la tecla, la marcamos como "apagada" (false)
    if (teclas.hasOwnProperty(key)) {
        teclas[key] = false;
        
        // Si ya soltamos TODAS las teclas de movimiento, volvemos a la animación Idle
        if (!personajeOcupado && !teclas.w && !teclas.a && !teclas.s && !teclas.d) {
            cambiarAnimacion(animIdle);
        }
    }
}

function intentarMover(deltaX, deltaZ, animacionNueva) {
    // 1. Cambiamos a la animación correspondiente
    cambiarAnimacion(animacionNueva);
    
    // 2. Movemos al personaje
    character.translateZ(deltaZ);
    character.translateX(deltaX);

    // 3. Revisamos si con ese movimiento chocó con algo
    boxPersonaje.setFromObject(character);
    let hayColision = false;
    for(let i = 0; i < murosColision.length; i++){
        if(boxPersonaje.intersectsBox(murosColision[i])){
            hayColision = true;
            break;
        }
    }

    // 4. Si chocó, lo regresamos a donde estaba (anulamos el movimiento)
    if(hayColision){
        character.translateZ(-deltaZ);
        character.translateX(-deltaX);
    }
}

function intentarMoverEnemigo(enemigo, desplazamientoVector, esPatrulla) {
    // 1. Guardamos la posición original antes de moverlo
    const posicionAnterior = enemigo.mesh.position.clone();

    // 2. Lo movemos
    enemigo.mesh.position.add(desplazamientoVector);
    // 3. Actualizamos su caja de colisión a esta nueva posición
    enemigo.cajaColision.setFromObject(enemigo.mesh);
    // 4. Verificamos si en esta nueva posición está chocando con algún muro/objeto
    let hayColision = false;
    for (let i = 0; i < murosColision.length; i++) {
        if (enemigo.cajaColision.intersectsBox(murosColision[i])) {
            hayColision = true;
            break;
        }
    }

    // 5. Si chocó, revertimos el movimiento
    if (hayColision) {
        enemigo.mesh.position.copy(posicionAnterior);
        // Si estaba patrullando y choca, hacemos que rote para que camine hacia otro lado
        if (esPatrulla) {
            const direccionAtras = new THREE.Vector3(0, 0, -0.15);
            direccionAtras.applyQuaternion(enemigo.mesh.quaternion);
            enemigo.mesh.position.add(direccionAtras);

            const opcionesGiros = [Math.PI / 2, -Math.PI / 2, Math.PI]; // Girar a la derecha, izquierda o dar la vuelta
            const giroElegido = opcionesGiros[Math.floor(Math.random() * opcionesGiros.length)];
            enemigo.mesh.rotation.y += giroElegido;
            enemigo.tiempoDireccion = 0; // Reiniciamos el tiempo para cambiar dirección
            enemigo.maxTiempoDireccion = 3 + Math.random() * 2; // Nuevo tiempo aleatorio para el próximo cambio de dirección
        }
    }
}

// Función auxiliar para transiciones fluidas entre animaciones 
function cambiarAnimacion(nuevaAccion) {
    if (!nuevaAccion || currentAction === nuevaAccion) return;
    
    nuevaAccion.reset();
    nuevaAccion.play();
    currentAction.crossFadeTo(nuevaAccion, 0.2, true);
    currentAction = nuevaAccion;
}

function cambiarAnimacionEnemigo(enemigo, nuevaAccion) {
    if (!nuevaAccion || enemigo.animActual === nuevaAccion) return;
    
    nuevaAccion.reset();
    nuevaAccion.play();
    enemigo.animActual.crossFadeTo(nuevaAccion, 0.2, true);
    enemigo.animActual = nuevaAccion;
}

function onWindowResize() {
    // Reajustar la cámara si cambia el tamaño de la ventana
    camera.aspect = window.innerWidth / (window.innerHeight - 80);
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight - 80);
}

function inicializarVRHUD() {
    // 1. Canvas gigante (Resolución 2K para máxima nitidez)
    vrHUDCanvas = document.createElement('canvas');
    vrHUDCanvas.width = 2048; 
    vrHUDCanvas.height = 1024;
    vrHUDContext = vrHUDCanvas.getContext('2d');

    vrHUDTexture = new THREE.CanvasTexture(vrHUDCanvas);
    
    const material = new THREE.MeshBasicMaterial({ 
        map: vrHUDTexture, 
        transparent: true, 
        depthTest: false 
    });
    
    // 2. Lámina 3D más ancha (4 metros de ancho x 2 de alto)
    const geometria = new THREE.PlaneGeometry(4, 2); 
    vrHUDMesh = new THREE.Mesh(geometria, material);

    // 3. Posición: Y = 0.2 (más arriba), Z = -2.5 (mucho más lejos de la cara)
    vrHUDMesh.position.set(0, 0.2, -2.5);
    vrHUDMesh.renderOrder = 999; 

    camera.add(vrHUDMesh);

    // =========================================================================
    // 🎯 NUEVO: CREACIÓN DE LA MIRA CENTRAL (RETÍCULA)
    // =========================================================================
    
    // a. Material verde táctico (depthTest en false para que las paredes no la tapen)
    const materialMira = new THREE.MeshBasicMaterial({
        color: "#FF0000",    // Color verde brillante
        transparent: true,
        opacity: 0.7,       // Ligeramente transparente para no estorbar
        depthTest: false 
    });

    // b. Anillo exterior de la mira (radio interno, radio externo, segmentos)
    const geometriaAnillo = new THREE.RingGeometry(0.02, 0.025, 32);
    const mira = new THREE.Mesh(geometriaAnillo, materialMira);
    
    // c. Punto central de la mira
    const geometriaPunto = new THREE.CircleGeometry(0.005, 16);
    const puntoCentro = new THREE.Mesh(geometriaPunto, materialMira);
    mira.add(puntoCentro); // Agrupamos el punto dentro del anillo

    // d. Posicionarla justo en el centro de los ojos, a 3 metros de distancia
    mira.position.set(0, -0.25, -3); 
    mira.renderOrder = 1000; // Se dibuja por encima del HUD y del mundo

    // e. Añadirla a la cámara para que siga tu cabeza
    camera.add(mira);
}

function actualizarHUDVR() {
    if (!vrHUDContext || !renderer.xr.isPresenting) return;

    const ctx = vrHUDContext;
    ctx.clearRect(0, 0, vrHUDCanvas.width, vrHUDCanvas.height);

    // =========================================================================
    // 🛑 1. PANTALLA DE PAUSA / INICIO VR 
    // =========================================================================
    if (juegoPausado && !gameOver) {
        ctx.fillStyle = "rgba(0, 20, 0, 0.9)";
        ctx.fillRect(0, 0, vrHUDCanvas.width, vrHUDCanvas.height);

        ctx.shadowColor = "black"; ctx.shadowBlur = 8;
        ctx.textAlign = "center";

        ctx.fillStyle = "#00ff00"; ctx.font = "bold 110px Arial";
        ctx.fillText("MODO VR INICIADO", 1024, 200);

        ctx.fillStyle = "#ffffff"; ctx.font = "48px Arial";
        ctx.fillText("Tómate tu tiempo para ajustar tus gafas y visualizar tu entorno.", 1024, 280);

        ctx.fillStyle = "#ffea00"; ctx.textAlign = "left"; ctx.font = "bold 52px Arial";
        ctx.fillText("📍 MISIÓN: Eliminar 50 objetivos antes de que acabe el tiempo.", 240, 500);
        
        ctx.fillStyle = "#ff5555";
        ctx.fillText("⚠️ PELIGRO: Si un enemigo te ataca, la partida terminará.", 240, 580);

        ctx.fillStyle = "#00ff00"; ctx.textAlign = "center"; ctx.font = "bold 64px Arial";
        ctx.fillText("Presiona el BOTÓN 'A' en tu mando derecho para EMPEZAR", 1024, 850);

        vrHUDTexture.needsUpdate = true;
        return;
    }

    // =========================================================================
    // 🛑 2. PANTALLAS DE VICTORIA Y DERROTA
    // =========================================================================
    if (gameOver) {
        ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
        ctx.fillRect(0, 0, vrHUDCanvas.width, vrHUDCanvas.height);

        ctx.shadowColor = "black"; ctx.shadowBlur = 15;
        ctx.shadowOffsetX = 6; ctx.shadowOffsetY = 6;
        ctx.textAlign = "center";

        const esVictoria = enemigosEliminados >= OBJETIVO_BAJAS;

        if (esVictoria) {
            ctx.fillStyle = "#00ff00"; ctx.font = "bold 140px Arial";
            ctx.fillText("¡MISIÓN CUMPLIDA!", 1024, 450);
            ctx.fillStyle = "#ffffff"; ctx.font = "bold 56px Arial";
            ctx.fillText("Has eliminado a todos los objetivos con éxito.", 1024, 550);
        } else {
            ctx.fillStyle = "#ff0000"; ctx.font = "bold 160px Arial";
            ctx.fillText("¡HAS CAÍDO!", 1024, 450);
            ctx.fillStyle = "#ffffff"; ctx.font = "bold 56px Arial";
            ctx.fillText("Misión fallida. El enemigo te ha superado.", 1024, 550);
        }

        ctx.fillStyle = "#ffea00"; ctx.font = "bold 48px Arial";
        ctx.fillText("Presiona el BOTÓN 'A' (Mando Derecho) para REINICIAR", 1024, 900);

        vrHUDTexture.needsUpdate = true;
        return; 
    }

    // =========================================================================
    // 3. HUD REPARTIDO EN LAS ESQUINAS PERIFÉRICAS (CENTRO LIBRE)
    // =========================================================================
    const COLOR_FONDO_CAJAS = "rgba(0, 50, 0, 0.7)"; 
    const COLOR_BORDES = "#00ff00";                  
    const COLOR_TEXTO_PRINCIPAL = "#00ff00";         
    const COLOR_TEXTO_SECUNDARIO = "#ffffff";        

    ctx.lineWidth = 6; // Bordes más gruesos para resolución 2K

    // --- 🧭 ESQUINA INFERIOR DERECHA: MUNICIÓN ---
    // Totalmente pegada a la esquina inferior derecha
    ctx.fillStyle = COLOR_FONDO_CAJAS; ctx.strokeStyle = COLOR_BORDES;
    ctx.beginPath(); ctx.shadowBlur = 0; 
    ctx.roundRect(1600, 860, 420, 140, 20); 
    ctx.fill(); ctx.stroke();
    
    ctx.shadowColor = "black"; ctx.shadowBlur = 6; ctx.shadowOffsetX = 3; ctx.shadowOffsetY = 3;
    ctx.fillStyle = COLOR_TEXTO_PRINCIPAL; ctx.font = "bold 48px Arial"; 
    ctx.textAlign = "center";
    ctx.fillText(`BALAS: ${municionActual} / 30`, 1810, 950); 

    // --- ⏱️ BORDE SUPERIOR CENTRAL: TIEMPO Y BAJAS ---
    // Pegado al "techo" de tu visión
    ctx.fillStyle = COLOR_FONDO_CAJAS; ctx.strokeStyle = COLOR_BORDES;
    ctx.beginPath(); ctx.shadowBlur = 0; 
    ctx.roundRect(512, 10, 1024, 100, 20); 
    ctx.fill(); ctx.stroke();
    
    ctx.shadowBlur = 6; ctx.fillStyle = COLOR_TEXTO_SECUNDARIO; ctx.font = "bold 42px Arial"; 
    ctx.fillText(`TIEMPO: ${Math.floor(tiempoRestante)}s   |   BAJAS: ${enemigosEliminados} / ${OBJETIVO_BAJAS}`, 1024, 75);

    // --- 🎮 ESQUINA INFERIOR IZQUIERDA: CONTROLES ---
    // Totalmente pegada a la esquina inferior izquierda
    ctx.fillStyle = COLOR_FONDO_CAJAS; ctx.strokeStyle = COLOR_BORDES;
    ctx.beginPath(); ctx.shadowBlur = 0; 
    ctx.roundRect(20, 765, 600, 260, 5); 
    ctx.fill(); ctx.stroke();
    
    ctx.shadowBlur = 6; ctx.fillStyle = COLOR_TEXTO_PRINCIPAL; ctx.font = "bold 38px Arial"; 
    ctx.textAlign = "left";
    ctx.fillText(" CONTROLES VR:", 60, 810);
    ctx.fillStyle = COLOR_TEXTO_SECUNDARIO; ctx.font = "32px Arial";
    ctx.fillText("• Joystick Izquierdo: Caminar", 60, 860);
    ctx.fillText("• Gira tu cuerpo real para apuntar", 60, 910);
    ctx.fillText("• Gatillo superior: Disparar", 60, 960);
    ctx.fillText("• Gatillo inferior: Recargar", 60, 1010);

    vrHUDTexture.needsUpdate = true;
}

function animate() {
    renderer.setAnimationLoop(animate);

    if(luzFuego) luzFuego.intensity = 3 + Math.random()*2;
    const delta = clock.getDelta();
    
    // 🛑 SOLO MOVER JUGADOR Y ENEMIGOS SI NO HAY PAUSA NI GAME OVER
    if (!gameOver && !juegoPausado) {
        
        // ... (Movimiento PC) ...
        if (character && !personajeOcupado) {
            const velocidad = 1.0 * delta; 
            if (teclas.w) intentarMover(0, velocidad, animCaminar);
            if (teclas.s) intentarMover(0, -velocidad, animCaminarAtras);
            if (teclas.a) intentarMover(velocidad, 0, animCaminarIzq); 
            if (teclas.d) intentarMover(-velocidad, 0, animCaminarDer);
            boxPersonaje.setFromObject(character);
        }
        
        // ... (IA de Enemigos) ...
        if (character && enemigos.length > 0) {
            enemigos.forEach((enemigo) => {
                if (enemigo.mixer) enemigo.mixer.update(delta); 
                const distancia = enemigo.mesh.position.distanceTo(character.position);
                
                if (enemigo.estado === 'ataque') {
                    enemigo.mesh.lookAt(character.position);
                    return; 
                }
                
                if (distancia < DistanciaAtaque) {
                    enemigo.estado = 'ataque';
                    cambiarAnimacionEnemigo(enemigo, enemigo.animAtacar);
                    personajeOcupado = true;
                    cambiarAnimacion(animIdle); 
                } else if (distancia < DISTANCIA_DETECCION) {
                    enemigo.estado = 'persecucion';
                    cambiarAnimacionEnemigo(enemigo, enemigo.animCorrer);
                    enemigo.mesh.lookAt(character.position);
                    const velocidadCorrer = 1.5;
                    const direccion = new THREE.Vector3();
                    direccion.subVectors(character.position, enemigo.mesh.position).normalize();
                    const desplazamiento = direccion.multiplyScalar(velocidadCorrer * delta);
                    intentarMoverEnemigo(enemigo, desplazamiento, false);
                } else {
                    enemigo.estado = 'patrulla';
                    cambiarAnimacionEnemigo(enemigo, enemigo.animCaminar);
                    enemigo.tiempoDireccion += delta;
                    if (enemigo.tiempoDireccion >= enemigo.maxTiempoDireccion) {
                        const direccionGiro = Math.random() < 0.5 ? Math.PI /2 : -Math.PI/2; 
                        enemigo.mesh.rotation.y += direccionGiro;
                        enemigo.tiempoDireccion = 0;
                        enemigo.maxTiempoDireccion = 3 + Math.random() * 2; 
                    }
                    const direccionFrontal = new THREE.Vector3(0, 0, 1);
                    direccionFrontal.applyQuaternion(enemigo.mesh.quaternion);
                    const desplazamientoPatrulla = direccionFrontal.multiplyScalar(enemigo.velocidadPatrulla * delta);
                    intentarMoverEnemigo(enemigo, desplazamientoPatrulla, true);
                }
            });
        }

        // ... (Proyectiles) ...
        for (let i = proyectiles.length - 1; i >= 0; i--) {
            const p = proyectiles[i];
            const desplazamiento = p.direccion.clone().multiplyScalar(p.velocidad * delta);
            p.mesh.position.add(desplazamiento);
            p.distanciaRecorrida += desplazamiento.length();

            let chocoPared = false;
            const cajaBala = new THREE.Box3().setFromObject(p.mesh);
            for (let j = 0; j < murosColision.length; j++) {
                if (cajaBala.intersectsBox(murosColision[j])) { chocoPared = true; break; }
            }
            if (chocoPared || p.distanciaRecorrida > p.distanciaMaxima) {
                scene.remove(p.mesh); proyectiles.splice(i, 1);
            }
        }
    } 
    // 🛑 FIN DE BLOQUE DE LÓGICA DE JUEGO (Se salta si está pausado)

    // --- POSICIÓN Y ROTACIÓN CÁMARA (Siempre activa) ---
    if (character) {
        if (renderer.xr.isPresenting) {
            const eulerVR = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
            character.rotation.y = eulerVR.y + Math.PI;
            if (typeof cameraRig !== 'undefined') cameraRig.position.copy(character.position);
        } else {
            camera.position.copy(character.position);
            camera.position.y += 0.75;
            const direccionMirada = new THREE.Vector3(0, 0, 1);
            direccionMirada.applyQuaternion(character.quaternion);
            const puntoObjetivo = camera.position.clone().add(direccionMirada);
            camera.lookAt(puntoObjetivo);
        }
    }

    if (mixer) mixer.update(delta); 
    if (mixerBandera) mixerBandera.update(delta);

    // =========================================================================
    // LECTURA DE CONTROLES VR (INCLUYENDO BOTÓN 'A')
    // =========================================================================
    if (renderer.xr.isPresenting && controller1) {
        const session = renderer.xr.getSession();
        let botonA_Actual = false;

        if (session.inputSources.length > 0) {
            for (const source of session.inputSources) {
                // Joystick Izquierdo
                if (source.gamepad && source.handedness === "left") {
                    const axes = source.gamepad.axes;
                    vrMovement.forward = axes[3];
                    vrMovement.side = axes[2];
                }
                
                // Botón 'A' (Mando Derecho, Índice 4 en Meta Quest)
                if (source.gamepad && source.handedness === "right") {
                    if (source.gamepad.buttons[4] && source.gamepad.buttons[4].pressed) {
                        botonA_Actual = true;
                    }
                }
            }
        }

        // --- SISTEMA DE CLIC DEL BOTÓN 'A' ---
        if (botonA_Actual && !botonAPresionadoAnterior) {
            if (gameOver) {
                location.reload(); // Reinicia la página al morir/ganar
            } else if (juegoPausado) {
                juegoPausado = false; // Quita la pausa inicial
                if (musicaFondo && !musicaFondo.isPlaying) {
                    musicaFondo.play();
                }
            }
        }
        botonAPresionadoAnterior = botonA_Actual;
        // -------------------------------------

        // Movimiento Joystick (Solo funciona si NO está pausado)
        if (character && !personajeOcupado && !juegoPausado && !gameOver) {
            const velocidadVR = 2.5 * delta;
            if (Math.abs(vrMovement.forward) > 0.2) {
                const moveZ = -vrMovement.forward * velocidadVR;
                intentarMover(0, moveZ, animCaminar);
            }
            if (Math.abs(vrMovement.side) > 0.2) {
                const moveX = vrMovement.side * velocidadVR;
                intentarMover(-moveX, 0, animCaminar);
            }
        }
    }
    
    actualizarHUDVR();
    renderer.render(scene, camera);
}