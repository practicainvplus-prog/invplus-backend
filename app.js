const express = require('express');
const mysql = require('mysql2');
const bodyParser = require('body-parser');
const cors = require('cors');
const nodemailer = require('nodemailer'); 

const app = express();

// ==========================================
// CONFIGURACIÓN DE MIDDLEWARES
// ==========================================
app.use(cors());
app.use(express.json()); // Permite leer los envíos de JSON puro desde iniciar_sesion.html
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// ==========================================
// CONFIGURACIÓN DE LA BASE DE DATOS
// ==========================================
const conexion = mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: 'Multitech1*', 
    database: 'invplus_new'   
});

conexion.connect((err) => {
    if (err) {
        console.error('Error conectando a MySQL:', err);
    } else {
        console.log('Conectado exitosamente a la base de datos MySQL');
    }
});

// ==========================================
// CONFIGURACIÓN DE NODEMAILER (EL CARTERO)
// ==========================================
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: 'practicainvplus@gmail.com', 
        pass: 'zpifwzugefitchzi' // Tu clave de 16 letras activa
    }
});

// ==========================================
// 1. REGISTRO DE USUARIOS
// ==========================================
app.post('/crear-usuario', (req, res) => {
    const { fecha_nacimiento, tipo_documento, identificacion, nombres, apellidos, correo, password } = req.body;

    const sql = 'INSERT INTO usuarios (fecha_nacimiento, tipo_documento, identificacion, nombres, apellidos, correo, password) VALUES (?, ?, ?, ?, ?, ?, ?)';

    conexion.query(sql, [fecha_nacimiento, tipo_documento, identificacion, nombres, apellidos, correo, password], (err, result) => {
        if (err) {
            console.error('Error al insertar usuario:', err);
            return res.send(`
                <script>
                    alert("Error al registrar el usuario. Inténtalo de nuevo.");
                    window.history.back();
                </script>
            `);
        }
        res.send(`
            <script>
                window.location.href = "http://127.0.0.1:5500/InvPlus1.15/paginas/iniciar_sesion.html";
            </script>
        `);
    });
});

// ==========================================
// 2. INICIO DE SESIÓN (LOGIN)
// ==========================================
app.post('/login', (req, res) => {
    const { identificacion, password } = req.body;

    const sql = 'SELECT * FROM usuarios WHERE identificacion = ? AND password = ?';

    conexion.query(sql, [identificacion, password], (err, results) => {
        if (err) {
            console.error('Error en la consulta de login:', err);
            return res.status(500).send('ERROR');
        }

        if (results.length > 0) {
            res.send('OK');
        } else {
            res.send('NO');
        }
    });
});

// ==========================================
// 3. MOVIMIENTOS DE PRODUCTOS PRIVADOS
// ==========================================

// --- LEER PRODUCTOS DEL USUARIO ---
app.get('/obtener-mis-productos', (req, res) => {
    const id_usuario = req.query.id_usuario;

    if (!id_usuario) {
        return res.status(400).json([]);
    }

    const sql = 'SELECT nombre_producto FROM productos WHERE usuario_id = ?';
    conexion.query(sql, [id_usuario], (err, results) => {
        if (err) {
            console.error("Error al obtener productos:", err);
            return res.status(500).json([]);
        }
        res.json(results);
    });
});

// --- ENTRADA / INGRESO DE PRODUCTO (CON CÁLCULO DE VALOR ACTUAL) ---
app.post('/ingreso-producto', (req, res) => {
    const { nombre_producto, cantidad, id_usuario } = req.body;
    const entradaNum = parseInt(cantidad) || 0;

    // 1. Buscamos el último movimiento de este producto para saber el saldo anterior
    const sqlUltimoValor = 'SELECT valor_actual FROM historial_movimientos WHERE nombre_producto = ? AND usuario_id = ? ORDER BY fecha DESC LIMIT 1';
    
    conexion.query(sqlUltimoValor, [nombre_producto, id_usuario], (err, rows) => {
        if (err) console.error("Error buscando saldo anterior:", err);
        
        const saldoAnterior = (rows && rows.length > 0) ? rows[0].valor_actual : 0;
        const nuevoValorActual = saldoAnterior + entradaNum; // Se suma la entrada al stock

        // 2. Insertamos el nuevo movimiento con el valor actual calculado
        const sqlInsert = 'INSERT INTO historial_movimientos (nombre_producto, entrada, salida, valor_actual, usuario_id) VALUES (?, ?, 0, ?, ?)';
        
        conexion.query(sqlInsert, [nombre_producto, entradaNum, nuevoValorActual, id_usuario], (errInsert) => {
            if (errInsert) {
                console.error("Error al ingresar producto en MySQL:", errInsert);
                return res.send(`<script>window.history.back();</script>`);
            }
            // Redirección directa y silenciosa al menú principal
            res.send(`
                <script>
                    window.location.href = "http://127.0.0.1:5500/InvPlus1.15/paginas/pagina-principal.html";
                </script>
            `);
        });
    });
});

// --- SALIDA DE PRODUCTO (CON VALIDACIÓN DE STOCK MÁXIMO Y VALOR ACTUAL EN ALERTA) ---
app.post('/salida-producto', (req, res) => {
    const { nombre_producto, cantidad, id_usuario } = req.body;
    const salidaNum = parseInt(cantidad) || 0;

    // 1. Buscamos el último movimiento de este producto para verificar las existencias actuales
    const sqlUltimoValor = 'SELECT valor_actual FROM historial_movimientos WHERE nombre_producto = ? AND usuario_id = ? ORDER BY fecha DESC LIMIT 1';
    
    conexion.query(sqlUltimoValor, [nombre_producto, id_usuario], (err, rows) => {
        if (err) {
            console.error("Error buscando saldo anterior:", err);
            return res.send(`<script>alert("Error en el servidor"); window.history.back();</script>`);
        }
        
        const stockActual = (rows && rows.length > 0) ? rows[0].valor_actual : 0;

        // Validamos si el usuario intenta sacar más de lo que posee actualmente
        if (salidaNum > stockActual) {
            return res.send(`
                <script>
                    alert("No se puede proceder.\\n\\nLa cantidad solicitada (${salidaNum}) supera las existencias de este producto.\\n\\nValor Actual disponible: ${stockActual} unidades.");
                    window.history.back();
                </script>
            `);
        }

        // Si pasa la validación, restamos la cantidad al stock para hallar el nuevo saldo restante
        const nuevoValorActual = stockActual - salidaNum; 

        // 2. Insertamos el movimiento de salida con el nuevo valor actual calculado en la tabla
        const sqlInsert = 'INSERT INTO historial_movimientos (nombre_producto, entrada, salida, valor_actual, usuario_id) VALUES (?, 0, ?, ?, ?)';
        
        conexion.query(sqlInsert, [nombre_producto, salidaNum, nuevoValorActual, id_usuario], (errInsert) => {
            if (errInsert) {
                console.error("Error al registrar salida en MySQL:", errInsert);
                return res.send(`<script>window.history.back();</script>`);
            }
            // Redirección directa al menú principal tras el éxito
            res.send(`
                <script>
                    window.location.href = "http://127.0.0.1:5500/InvPlus1.15/paginas/pagina-principal.html";
                </script>
            `);
        });
    });
});

// --- REGISTRAR NUEVO PRODUCTO (CREAR PRODUCTO DESDE FORMULARIO) ---
app.post('/registrar-nuevo-producto', (req, res) => {
    const { nombre_producto, id_usuario } = req.body;

    if (!nombre_producto || !id_usuario) {
        return res.send(`
            <script>
                window.history.back();
            </script>
        `);
    }

    const sql = 'INSERT INTO productos (nombre_producto, usuario_id) VALUES (?, ?)';
    
    conexion.query(sql, [nombre_producto, id_usuario], (err, result) => {
        if (err) {
            console.error("Error al insertar producto en MySQL:", err);
            return res.send(`
                <script>
                    window.history.back();
                </script>
            `);
        }

        // Redirección directa e instantánea al menú principal
        res.send(`
            <script>
                window.location.href = "http://127.0.0.1:5500/InvPlus1.15/paginas/pagina-principal.html";
            </script>
        `);
    });
});

// --- OBTENER HISTORIAL COMPLETO DEL USUARIO (INCLUYENDO VALOR ACTUAL) ---
app.get('/obtener-historial', (req, res) => {
    const id_usuario = req.query.id_usuario;

    if (!id_usuario) {
        return res.status(400).json({ error: "Falta id_usuario" });
    }

    // Se extrae valor_actual para suministrarlo directo a la tabla de historial.html
    const sql = 'SELECT nombre_producto, entrada, salida, valor_actual, fecha FROM historial_movimientos WHERE usuario_id = ? ORDER BY fecha DESC';

    conexion.query(sql, [id_usuario], (err, results) => {
        if (err) {
            console.error("Error al consultar historial:", err);
            return res.status(500).json({ error: "Error en base de datos" });
        }
        res.json(results);
    });
});

// ==========================================
// 4. RECUPERAR CONTRASEÑA (EMAIL INCLUIDO)
// ==========================================
app.post('/recuperar-password', (req, res) => {
    const { correo, tipo_documento, identificacion } = req.body;

    const sql = 'SELECT password, nombres FROM usuarios WHERE correo = ? AND tipo_documento = ? AND identificacion = ?';

    conexion.query(sql, [correo, tipo_documento, identificacion], (err, results) => {
        if (err) {
            console.error("Error buscando credenciales:", err);
            return res.send(`<script>alert("Error interno de base de datos"); window.history.back();</script>`);
        }

        if (results.length > 0) {
            const passRecuperada = results[0].password;
            const nombreUsuario = results[0].nombres;

            const mailOptions = {
                from: 'practicainvplus@gmail.com',
                to: correo,
                subject: 'Recuperación de contraseña - InvPlus',
                html: `
                    <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #1f53c5;">
                        <h2 style="color: #1f53c5;">Hola ${nombreUsuario},</h2>
                        <p>Has solicitado recuperar tu acceso a <strong>InvPlus</strong>.</p>
                        <p>Tu contraseña registrada es: <strong style="color: #d9534f;">${passRecuperada}</strong></p>
                    </div>
                `
            };

            transporter.sendMail(mailOptions, (error, info) => {
                if (error) {
                    console.error("Error enviando email:", error);
                    return res.send(`<script>alert("Error al enviar el correo técnico"); window.history.back();</script>`);
                }
                
                res.send(`
                    <script>
                        alert("¡Validación exitosa! La contraseña ha sido enviada a: ${correo}");
                        window.location.href = "http://127.0.0.1:5500/InvPlus1.15/paginas/iniciar_sesion.html";
                    </script>
                `);
            });

        } else {
            res.send(`
                <script>
                    alert("Los datos no coinciden con nuestros registros.");
                    window.history.back();
                </script>
            `);
        }
    });
});

// ==========================================
// INICIO DEL SERVIDOR
// ==========================================
// ==========================================
// INICIO DEL SERVIDOR (ADAPTADO PARA LA NUBE)
// ==========================================
const PUERTO = process.env.PORT || 3000; 
app.listen(PUERTO, () => {
    console.log(`Servidor InvPlus corriendo perfectamente en el puerto ${PUERTO}`);
});