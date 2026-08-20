-- ============================================================
-- 009_part_time.sql — Contrato a tiempo parcial (art. 12.4.c ET)
--
-- El artículo 12.4.c impone para el tiempo parcial una obligación propia y más
-- exigente que la del art. 34.9: la jornada «se registrará día a día y se
-- totalizará mensualmente, entregando copia al trabajador, junto con el recibo de
-- salarios, del resumen de todas las horas realizadas en cada mes, tanto las
-- ordinarias como las complementarias».
--
-- Y, sobre todo: una persona a tiempo parcial NO puede hacer horas
-- extraordinarias (art. 12.4.c, párrafo segundo). Lo que trabaja por encima de su
-- jornada son HORAS COMPLEMENTARIAS, con su propio régimen —pacto escrito, tope
-- del 30% de las ordinarias ampliable por convenio, preaviso—. Llamarlas
-- «extraordinarias», como se venían clasificando, no es un matiz de vocabulario:
-- son figuras jurídicas distintas, se retribuyen distinto y el tope anual de 80
-- horas del art. 35.2 no les aplica.
--
-- Por qué una columna nueva y no seguir mirando `contract_type`: ese campo es
-- texto libre con un desplegable que mezclaba cosas que no se excluyen entre sí
-- («Indefinido», «Temporal», «Tiempo parcial»). Un contrato indefinido a tiempo
-- parcial no se podía expresar, y clasificar horas a partir de un LIKE sobre texto
-- libre es exactamente lo que no debe decidir una nómina.
-- ============================================================

ALTER TABLE users
    ADD COLUMN part_time BOOLEAN NOT NULL DEFAULT FALSE,
    -- Tope de complementarias pactado, en porcentaje de las ordinarias. El ET fija
    -- el 30%; el convenio puede llegar al 60%. NULL = no hay pacto de horas
    -- complementarias, así que cualquier hora por encima de la jornada es un aviso.
    ADD COLUMN complementary_pct NUMERIC(5,2);

ALTER TABLE users
    ADD CONSTRAINT users_complementary_pct_range
    CHECK (complementary_pct IS NULL OR (complementary_pct > 0 AND complementary_pct <= 60));

-- Solo tiene sentido pactar complementarias en un contrato a tiempo parcial.
ALTER TABLE users
    ADD CONSTRAINT users_complementary_needs_part_time
    CHECK (complementary_pct IS NULL OR part_time);

-- Se rescata lo que ya estaba dicho en el texto libre: quien tuviera «parcial»
-- en su tipo de contrato pasa a tenerlo marcado de verdad.
UPDATE users SET part_time = TRUE WHERE contract_type ILIKE '%parcial%';

CREATE INDEX idx_users_part_time ON users(org_id) WHERE part_time;

COMMENT ON COLUMN users.part_time IS
    'Contrato a tiempo parcial: las horas sobre la jornada son complementarias, no extraordinarias (art. 12.4.c ET).';
